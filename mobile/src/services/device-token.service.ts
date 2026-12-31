import api from "../config/api";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Sentry from "../../sentry";

const DEVICE_TOKEN_ID_KEY = "device_token_id";

export class DeviceTokenService {
  /**
   * Register device token and store the returned ID
   * Updates stored ID if token refreshes (same user, new token)
   */
  async registerToken(token: string): Promise<void> {
    try {
      const response = await api.post("/device-token", {
        token,
        platform: Platform.OS === "ios" ? "iOS" : "Android",
      });

      // Store the device token ID for later deletion
      if (response.data?.id) {
        const previousId = await AsyncStorage.getItem(DEVICE_TOKEN_ID_KEY);
        await AsyncStorage.setItem(DEVICE_TOKEN_ID_KEY, response.data.id);
        // Token refreshed: drop the old one, or this phone could get every alert twice.
        if (previousId && previousId !== response.data.id) {
          await this.deleteToken(previousId).catch(() => {});
        }
      }
    } catch (error: any) {
      Sentry.captureException(error, {
        tags: { feature: "device_token_registration" },
        extra: {
          status: error?.response?.status,
          body: error?.response?.data,
          platform: Platform.OS,
        },
      });
      throw error;
    }
  }

  /**
   * Delete device token by ID
   */
  async deleteToken(id: string): Promise<void> {
    await api.delete(`/device-token/${id}`);
  }

  /**
   * Unregister current device token
   * Uses the stored device token ID to delete from backend
   * Falls back gracefully if ID is not found
   */
  async unregisterToken(): Promise<void> {
    try {
      // Get stored device token ID
      const deviceTokenId = await AsyncStorage.getItem(DEVICE_TOKEN_ID_KEY);

      if (deviceTokenId) {
        // Delete using the stored ID
        await this.deleteToken(deviceTokenId);
        // Clear stored ID
        await AsyncStorage.removeItem(DEVICE_TOKEN_ID_KEY);
      }
    } catch (error: any) {
      Sentry.captureException(error, {
        tags: { feature: "device_token_unregistration" },
      });
      // Don't fail logout if backend deletion fails
      // The token will be invalidated on Firebase side anyway
      // Still try to clear stored ID
      await AsyncStorage.removeItem(DEVICE_TOKEN_ID_KEY).catch(() => {});
    }
  }
}

export const deviceTokenService = new DeviceTokenService();
