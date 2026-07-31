import { createHmac, timingSafeEqual } from "node:crypto";

import type { Logger } from "../logger/logger.interface.js";
import { ServiceError } from "../shared/service-error.js";

interface SignedAccess {
  expires: number;
  signature: string;
}

export class SignedUrlService {
  constructor(
    private readonly secret: string,
    private readonly expirationSeconds: number,
    private readonly logger: Logger,
    private readonly now: () => number = Date.now,
  ) {}

  createUploadChunkSignature(
    uploadId: string,
    chunkNumber: number,
  ): SignedAccess {
    return this.createSignature("upload-chunk", uploadId, chunkNumber);
  }

  createDownloadSignature(uploadId: string): SignedAccess {
    return this.createSignature("download", uploadId, null);
  }

  verifyUploadChunkSignature(
    uploadId: string,
    chunkNumber: number,
    expires: number,
    signature: string,
  ): void {
    this.verifySignature(
      "upload-chunk",
      uploadId,
      chunkNumber,
      expires,
      signature,
    );
  }

  verifyDownloadSignature(
    uploadId: string,
    expires: number,
    signature: string,
  ): void {
    this.verifySignature("download", uploadId, null, expires, signature);
  }

  private createSignature(
    operation: string,
    uploadId: string,
    chunkNumber: number | null,
  ): SignedAccess {
    const expires = Math.floor(this.now() / 1000) + this.expirationSeconds;
    const payload = this.createPayload(
      operation,
      uploadId,
      chunkNumber,
      expires,
    );

    this.logger.debug("Signed access created", {
      operation,
      uploadId,
      chunkNumber,
      expires,
    });

    return {
      expires,
      signature: this.sign(payload),
    };
  }

  private verifySignature(
    operation: string,
    uploadId: string,
    chunkNumber: number | null,
    expires: number,
    signature: string,
  ): void {
    if (expires <= Math.floor(this.now() / 1000)) {
      this.logger.warn("Expired signed access rejected", {
        operation,
        uploadId,
        chunkNumber,
      });
      throw new ServiceError("SIGNATURE_EXPIRED", "Signed access has expired.");
    }

    if (!/^[a-f0-9]{64}$/i.test(signature)) {
      this.logger.warn("Malformed signature rejected", {
        operation,
        uploadId,
        chunkNumber,
      });
      throw new ServiceError("INVALID_SIGNATURE", "Signature is invalid.");
    }

    const payload = this.createPayload(
      operation,
      uploadId,
      chunkNumber,
      expires,
    );
    const expected = Buffer.from(this.sign(payload), "hex");
    const received = Buffer.from(signature, "hex");

    if (!timingSafeEqual(expected, received)) {
      this.logger.warn("Invalid signature rejected", {
        operation,
        uploadId,
        chunkNumber,
      });
      throw new ServiceError("INVALID_SIGNATURE", "Signature is invalid.");
    }
  }

  private createPayload(
    operation: string,
    uploadId: string,
    chunkNumber: number | null,
    expires: number,
  ): string {
    return `${operation}:${uploadId}:${chunkNumber ?? ""}:${expires}`;
  }

  private sign(payload: string): string {
    return createHmac("sha256", this.secret).update(payload).digest("hex");
  }
}