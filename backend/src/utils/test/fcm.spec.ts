import { sendEachAndCleanup } from "../fcm";

describe("sendEachAndCleanup", () => {
  it("splits above FCM's 500-message limit and cleans up tokens from every chunk", async () => {
    const sendEach = jest.fn(async (batch: any[]) => {
      const responses = batch.map((m) =>
        m.token === "tok-501"
          ? { success: false, error: { code: "messaging/registration-token-not-registered" } }
          : { success: true },
      );
      const failureCount = responses.filter((r) => !r.success).length;
      return { responses, failureCount, successCount: batch.length - failureCount };
    });
    const messages = Array.from({ length: 502 }, (_, i) => ({ token: `tok-${i}` }));
    const repo = { delete: jest.fn() };
    const logger = { debug() {}, warn() {}, log() {}, error() {} };

    await sendEachAndCleanup(
      { messaging: () => ({ sendEach }) } as any,
      messages,
      new Map(messages.map((m, i) => [m.token, `id-${i}`])),
      repo as any,
      logger as any,
    );

    expect(sendEach.mock.calls.map(([batch]) => batch.length)).toEqual([500, 2]);
    expect(repo.delete.mock.calls[0][0].id.value).toEqual(["id-501"]);
  });
});
