import api from "../config/api";
import { Status } from "../types";

export class StatusService {
  /** Coalesces overlapping GET /status/friends (e.g. mount + useFocusEffect + push). */
  private friendsStatusInFlight: Promise<Status[]> | null = null;

  async getMyStatus(): Promise<Status> {
    const response = await api.get("/status/me");
    return response.data;
  }

  async updateStatus(
    optionId: string,
    note?: string,
    expiresAt?: Date,
  ): Promise<Status> {
    const response = await api.patch("/status", {
      option_id: optionId,
      note,
      expires_at: expiresAt?.toISOString(),
    });
    return response.data;
  }

  /**
   * @param options.fresh Don't join a request that is already running. Use when something just
   * changed (push, removal, visibility): the running one may have read the old data.
   */
  async getFriendsStatus(options?: { fresh?: boolean }): Promise<Status[]> {
    if (this.friendsStatusInFlight && !options?.fresh) {
      return this.friendsStatusInFlight;
    }
    const request: Promise<Status[]> = api
      .get("/status/friends")
      .then((response) => response.data)
      .finally(() => {
        // A newer request may have replaced this one.
        if (this.friendsStatusInFlight === request) this.friendsStatusInFlight = null;
      });
    this.friendsStatusInFlight = request;
    return request;
  }
}

export const statusService = new StatusService();
