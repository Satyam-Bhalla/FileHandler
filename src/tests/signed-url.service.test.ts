import { SignedUrlService } from "../services/signed-url.service.js";
import { testLogger } from "./test-logger.js";

describe("SignedUrlService", () => {
  let now = 1_000_000;
  let service: SignedUrlService;

  beforeEach(() => {
    now = 1_000_000;
    service = new SignedUrlService("test-secret", 60, testLogger, () => now);
  });

  it("creates and verifies an upload chunk signature", () => {
    const signedAccess = service.createUploadChunkSignature("upload-1", 2);

    expect(signedAccess.expires).toBe(1060);
    expect(() =>
      service.verifyUploadChunkSignature(
        "upload-1",
        2,
        signedAccess.expires,
        signedAccess.signature,
      ),
    ).not.toThrow();
  });

  it("rejects a signature when its resource details are changed", () => {
    const signedAccess = service.createUploadChunkSignature("upload-1", 2);

    expect(() =>
      service.verifyUploadChunkSignature(
        "upload-1",
        3,
        signedAccess.expires,
        signedAccess.signature,
      ),
    ).toThrow(expect.objectContaining({ code: "INVALID_SIGNATURE" }));
  });

  it("does not accept an upload signature for a download", () => {
    const signedAccess = service.createUploadChunkSignature("upload-1", 2);

    expect(() =>
      service.verifyDownloadSignature(
        "upload-1",
        signedAccess.expires,
        signedAccess.signature,
      ),
    ).toThrow(expect.objectContaining({ code: "INVALID_SIGNATURE" }));
  });

  it("rejects an expired signature", () => {
    const signedAccess = service.createDownloadSignature("upload-1");
    now = signedAccess.expires * 1000;

    expect(() =>
      service.verifyDownloadSignature(
        "upload-1",
        signedAccess.expires,
        signedAccess.signature,
      ),
    ).toThrow(expect.objectContaining({ code: "SIGNATURE_EXPIRED" }));
  });
});