import { InternalServerErrorException } from "@nestjs/common";
import { UserService } from "../user.service";
import { LIFETIME_PREMIUM_UNTIL, hasPremiumAccess } from "../../utils/premium";

const USER_ID = "aaaaaaaa-0000-0000-0000-000000000001";
const PEER_ID = "bbbbbbbb-0000-0000-0000-000000000002";

describe("UserService.delete", () => {
  let connections: string[];
  let userRepo: { findOne: jest.Mock; remove: jest.Mock };
  let connectionsService: {
    getPeerIds: jest.Mock;
    notifyPeersUserAccountDeleted: jest.Mock;
  };
  let service: UserService;

  beforeEach(() => {
    connections = [PEER_ID];
    userRepo = {
      findOne: jest.fn().mockResolvedValue({ id: USER_ID }),
      // Mirrors the FK cascade: connection rows vanish with the user.
      remove: jest.fn(async () => {
        connections = [];
      }),
    };
    connectionsService = {
      getPeerIds: jest.fn(async () => connections),
      notifyPeersUserAccountDeleted: jest.fn().mockResolvedValue(undefined),
    };
    service = new UserService(
      userRepo as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      connectionsService as any,
    );
  });

  it("notifies peers that were connected before the cascade", async () => {
    await service.delete(USER_ID);

    expect(connectionsService.notifyPeersUserAccountDeleted).toHaveBeenCalledWith(
      USER_ID,
      [PEER_ID],
    );
  });

  it("doesn't wait for the pushes", async () => {
    connectionsService.notifyPeersUserAccountDeleted.mockReturnValue(new Promise(() => {}));

    await service.delete(USER_ID); // would time out
  });

  it("does not notify peers when the delete fails", async () => {
    userRepo.remove.mockRejectedValue(new Error("DB down"));

    await expect(service.delete(USER_ID)).rejects.toThrow(InternalServerErrorException);
    expect(connectionsService.notifyPeersUserAccountDeleted).not.toHaveBeenCalled();
  });
});

describe("UserService.updatePremiumExpiration", () => {
  const HOUR = 60 * 60 * 1000;

  async function update(existing: Date | null, next: Date | null, force = false) {
    const user: any = { id: USER_ID, premium_until: existing };
    const repo = {
      findOne: jest.fn().mockResolvedValue(user),
      save: jest.fn(async (u) => u),
    };
    const service = new UserService(
      repo as any, {} as any, {} as any, {} as any, {} as any, {} as any,
    );
    return service.updatePremiumExpiration(USER_ID, next, undefined, force);
  }

  it("keeps the end date on natural expiry, so the grace period applies", async () => {
    const ended = new Date(Date.now() - HOUR);
    const user = await update(ended, null);
    expect(user.premium_until).toEqual(ended);
    expect(hasPremiumAccess(user)).toBe(true);
  });

  it("ignores a late expiry after a renewal", async () => {
    const renewed = new Date(Date.now() + HOUR);
    expect((await update(renewed, null)).premium_until).toEqual(renewed);
  });

  it.each([
    ["still paid", HOUR],
    ["in grace", -HOUR],
  ])("revokes at once, without grace, when %s", async (_name, offset) => {
    const user = await update(new Date(Date.now() + offset), null, true);
    expect(user.premium_until).not.toBeNull();
    expect(hasPremiumAccess(user)).toBe(false);
  });

  it("never revokes lifetime access or marks a never-premium user as lapsed", async () => {
    expect((await update(LIFETIME_PREMIUM_UNTIL, null, true)).premium_until).toEqual(
      LIFETIME_PREMIUM_UNTIL,
    );
    expect((await update(null, null, true)).premium_until).toBeNull();
  });
});
