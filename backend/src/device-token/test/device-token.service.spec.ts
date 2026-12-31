import { Test, TestingModule } from "@nestjs/testing";
import { getRepositoryToken } from "@nestjs/typeorm";
import { InternalServerErrorException } from "@nestjs/common";
import { In } from "typeorm";

import { DeviceTokenService } from "../device-token.service";
import { DeviceToken, Platform } from "../../entities/device-token.entity";
import { UserService } from "../../user/user.service";
import { EmailService } from "../../email/email.service";
import { User } from "../../entities/user.entity";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeUser(overrides: Partial<User> = {}): User {
  const user = new User();
  user.id = "user-uuid-1";
  user.firebase_uid = "firebase-uid-1";
  user.email = "alice@example.com";
  user.first_name = "Alice";
  user.last_name = "Smith";
  user.premium_until = null;
  user.revenuecat_id = null;
  user.first_login_at = new Date("2026-01-01T00:00:00.000Z");
  user.created_at = new Date("2026-01-01T00:00:00.000Z");
  user.updated_at = new Date("2026-01-01T00:00:00.000Z");
  return Object.assign(user, overrides);
}

function makeDeviceToken(overrides: Partial<DeviceToken> = {}): DeviceToken {
  const dt = new DeviceToken();
  dt.id = "dt-uuid-1";
  dt.user_id = "user-uuid-1";
  dt.token = "fcm-token-abc";
  dt.platform = Platform.IOS;
  dt.created_at = new Date("2026-01-01T00:00:00.000Z");
  dt.updated_at = new Date("2026-01-01T00:00:00.000Z");
  return Object.assign(dt, overrides);
}

// ---------------------------------------------------------------------------
// Mock factories
// ---------------------------------------------------------------------------

const mockDeviceTokenRepository = () => ({
  findOne: jest.fn(),
  find: jest.fn(),
  upsert: jest.fn(),
  delete: jest.fn(),
});

const mockUserService = () => ({
  findById: jest.fn(),
});

const mockEmailService = () => ({
  sendNewDeviceAlert: jest.fn(),
});

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------

describe("DeviceTokenService", () => {
  let service: DeviceTokenService;
  let deviceTokenRepo: ReturnType<typeof mockDeviceTokenRepository>;
  let userService: ReturnType<typeof mockUserService>;
  let emailService: ReturnType<typeof mockEmailService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DeviceTokenService,
        {
          provide: getRepositoryToken(DeviceToken),
          useFactory: mockDeviceTokenRepository,
        },
        { provide: UserService, useFactory: mockUserService },
        { provide: EmailService, useFactory: mockEmailService },
      ],
    }).compile();

    service = module.get<DeviceTokenService>(DeviceTokenService);
    deviceTokenRepo = module.get(getRepositoryToken(DeviceToken));
    userService = module.get(UserService);
    emailService = module.get(EmailService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  // =========================================================================
  // registerToken
  // =========================================================================

  describe("registerToken", () => {
    const USER = "user-uuid-1";

    it("upserts on the token, so the same device never has two owners", async () => {
      const saved = makeDeviceToken();
      deviceTokenRepo.find.mockResolvedValue([]);
      deviceTokenRepo.findOne.mockResolvedValue(saved);

      const result = await service.registerToken(USER, "fcm-token-abc", Platform.IOS);

      expect(deviceTokenRepo.upsert).toHaveBeenCalledWith(
        { user_id: USER, token: "fcm-token-abc", platform: Platform.IOS },
        ["token"],
      );
      expect(result).toBe(saved);
    });

    it("keeps the user's other device on the same platform", async () => {
      deviceTokenRepo.find.mockResolvedValue([makeDeviceToken({ token: "phone-1" })]);
      deviceTokenRepo.findOne.mockResolvedValue(makeDeviceToken({ id: "dt-2", token: "phone-2" }));

      await service.registerToken(USER, "phone-2", Platform.IOS);

      expect(deviceTokenRepo.delete).not.toHaveBeenCalled();
    });

    it("prunes the oldest rows beyond 10 devices, never the current one", async () => {
      // Newest first, as the query orders them; the current token is the oldest row.
      const rows = Array.from({ length: 11 }, (_, i) =>
        makeDeviceToken({ id: `dt-${i}`, token: `tok-${i}` }),
      );
      deviceTokenRepo.find.mockResolvedValue(rows);
      deviceTokenRepo.findOne.mockResolvedValue(rows[10]);

      await service.registerToken(USER, "tok-10", Platform.IOS);

      expect(deviceTokenRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ order: { updated_at: "DESC" } }),
      );
      expect(deviceTokenRepo.delete).toHaveBeenCalledWith({ id: In(["dt-9"]), user_id: USER });
    });

    it("still succeeds when pruning fails", async () => {
      const rows = Array.from({ length: 10 }, (_, i) =>
        makeDeviceToken({ id: `dt-${i}`, token: `tok-${i}` }),
      );
      const saved = makeDeviceToken({ token: "new" });
      deviceTokenRepo.find.mockResolvedValue(rows);
      deviceTokenRepo.findOne.mockResolvedValue(saved);
      deviceTokenRepo.delete.mockRejectedValue(new Error("DB busy"));

      await expect(service.registerToken(USER, "new", Platform.IOS)).resolves.toBe(saved);
    });

    describe("new device alert", () => {
      const register = (existing: DeviceToken[], user: User | null) => {
        deviceTokenRepo.find.mockResolvedValue(existing);
        deviceTokenRepo.findOne.mockResolvedValue(makeDeviceToken());
        userService.findById.mockResolvedValue(user);
        return service.registerToken(USER, "new-ios-token", Platform.IOS);
      };
      const androidToken = () => makeDeviceToken({ platform: Platform.ANDROID });

      it("is sent for the first device on a new platform", async () => {
        const user = makeUser();
        await register([androidToken()], user);
        expect(emailService.sendNewDeviceAlert).toHaveBeenCalledWith(
          user.email,
          { platform: Platform.IOS },
          user.first_name,
        );
      });

      it("is not sent for the user's first device", async () => {
        await register([], makeUser());
        expect(emailService.sendNewDeviceAlert).not.toHaveBeenCalled();
      });

      it("is not sent when the platform is already known (token refresh)", async () => {
        await register([makeDeviceToken({ token: "old-ios-token" })], makeUser());
        expect(emailService.sendNewDeviceAlert).not.toHaveBeenCalled();
      });

      it("is not sent when first_login_at is null", async () => {
        await register([androidToken()], makeUser({ first_login_at: null }));
        expect(emailService.sendNewDeviceAlert).not.toHaveBeenCalled();
      });

      it("does not fail registration when the email fails", async () => {
        emailService.sendNewDeviceAlert.mockRejectedValue(new Error("SMTP timeout"));
        await expect(register([androidToken()], makeUser())).resolves.toBeDefined();
      });
    });

    it("throws InternalServerErrorException on DB failure", async () => {
      deviceTokenRepo.find.mockResolvedValue([]);
      deviceTokenRepo.upsert.mockRejectedValue(new Error("DB connection lost"));

      await expect(
        service.registerToken(USER, "token", Platform.IOS),
      ).rejects.toThrow(InternalServerErrorException);
    });
  });

  // =========================================================================
  // deleteToken
  // =========================================================================

  describe("deleteToken", () => {
    it("deletes the token successfully when user owns it", async () => {
      deviceTokenRepo.delete.mockResolvedValue({ affected: 1 });

      await service.deleteToken("dt-uuid-1", "user-uuid-1");

      expect(deviceTokenRepo.delete).toHaveBeenCalledWith({
        id: "dt-uuid-1",
        user_id: "user-uuid-1",
      });
    });

    it("logs warning and returns without error if token not found", async () => {
      deviceTokenRepo.delete.mockResolvedValue({ affected: 0 });

      // Should not throw
      await expect(
        service.deleteToken("nonexistent-uuid", "user-uuid-1"),
      ).resolves.toBeUndefined();
    });

    it("logs warning and returns without error if token belongs to different user", async () => {
      // When user_id does not match, delete returns affected: 0
      deviceTokenRepo.delete.mockResolvedValue({ affected: 0 });

      await expect(
        service.deleteToken("dt-uuid-1", "different-user-uuid"),
      ).resolves.toBeUndefined();

      // The delete call still went through with the correct filter
      expect(deviceTokenRepo.delete).toHaveBeenCalledWith({
        id: "dt-uuid-1",
        user_id: "different-user-uuid",
      });
    });

    it("throws InternalServerErrorException on DB failure", async () => {
      deviceTokenRepo.delete.mockRejectedValue(new Error("DB error"));

      await expect(
        service.deleteToken("dt-uuid-1", "user-uuid-1"),
      ).rejects.toThrow(InternalServerErrorException);
    });
  });
});
