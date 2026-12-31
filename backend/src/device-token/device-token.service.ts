import {
  Injectable,
  InternalServerErrorException,
  Inject,
  forwardRef,
} from "@nestjs/common";
import { StructuredLogger } from "../common/logger/structured-logger";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";
import { DeviceToken, Platform } from "../entities/device-token.entity";
import { UserService } from "../user/user.service";
import { EmailService } from "../email/email.service";

/**
 * Also keeps one status update under FCM's 500 messages per sendEach call:
 * 24 friends x 10 devices x 2 messages (alert + data-only) = 480.
 */
const MAX_DEVICES_PER_USER = 10;

@Injectable()
export class DeviceTokenService {
  private readonly logger = new StructuredLogger(DeviceTokenService.name);

  constructor(
    @InjectRepository(DeviceToken)
    private deviceTokenRepository: Repository<DeviceToken>,
    @Inject(forwardRef(() => UserService))
    private userService: UserService,
    private emailService: EmailService
  ) {}

  /**
   * Registers a device. The token identifies the physical device, so registering one that
   * belongs to another account moves it: the previous user must stop receiving pushes there.
   */
  async registerToken(userId: string, token: string, platform: Platform) {
    try {
      const existingTokens = await this.deviceTokenRepository.find({
        where: { user_id: userId },
        order: { updated_at: "DESC" },
      });

      // Atomic insert-or-take-over, safe against concurrent registrations.
      await this.deviceTokenRepository.upsert(
        { user_id: userId, token, platform },
        ["token"],
      );
      const savedToken = await this.deviceTokenRepository.findOne({
        where: { token, user_id: userId },
      });
      if (!savedToken) {
        throw new Error("Device token missing after upsert");
      }

      await this.pruneOldTokens(
        existingTokens.filter((t) => t.token !== token),
      );

      // Alert only for the first device on a platform. A new token on a known platform is
      // usually a refresh or reinstall, which can't be told apart from a second device.
      const isNewPlatform = !existingTokens.some((t) => t.platform === platform);
      if (isNewPlatform && existingTokens.length > 0) {
        await this.sendNewDeviceAlert(userId, platform);
      }

      return savedToken;
    } catch (error: any) {
      this.logger.error(
        `Error registering device token: ${error.message}`,
        error.stack
      );
      throw new InternalServerErrorException("Failed to register device token");
    }
  }

  /**
   * Refreshed tokens leave their old row behind until FCM rejects it, so cap rows per user.
   * @param otherTokens the user's tokens except the one just registered, newest first
   */
  private async pruneOldTokens(otherTokens: DeviceToken[]): Promise<void> {
    const excess = otherTokens.slice(MAX_DEVICES_PER_USER - 1);
    if (excess.length === 0) return;
    try {
      await this.deviceTokenRepository.delete({
        id: In(excess.map((t) => t.id)),
        user_id: excess[0].user_id,
      });
    } catch (error: any) {
      // The new token is already registered; pruning can wait for the next registration.
      this.logger.warn(`Failed to prune old device tokens: ${error.message}`);
    }
  }

  private async sendNewDeviceAlert(
    userId: string,
    platform: Platform
  ): Promise<void> {
    try {
      const user = await this.userService.findById(userId);
      if (user && user.email && user.first_login_at) {
        // Location detection would require an IP geolocation service, so it is omitted
        await this.emailService.sendNewDeviceAlert(
          user.email,
          { platform },
          user.first_name
        );
      }
    } catch (emailError: any) {
      // Don't fail token registration if email fails
      this.logger.warn(
        `Failed to send new device alert: ${emailError.message}`
      );
    }
  }

  async deleteToken(id: string, userId: string) {
    try {
      const result = await this.deviceTokenRepository.delete({
        id,
        user_id: userId,
      });
      if (result.affected === 0) {
        this.logger.warn(
          `Attempted to delete non-existent or unauthorized device token: ${id}`
        );
      }
    } catch (error: any) {
      this.logger.error(
        `Error deleting device token: ${error.message}`,
        error.stack
      );
      throw new InternalServerErrorException("Failed to delete device token");
    }
  }
}
