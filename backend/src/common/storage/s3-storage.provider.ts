import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StorageProvider } from './storage-provider.interface.js';

/**
 * The one live adapter behind `StorageProvider`. Talks to any S3-compatible
 * endpoint (AWS S3, Cloudflare R2, DigitalOcean Spaces, or MinIO for local
 * dev) -- the choice is a deploy-time config value (`S3_ENDPOINT`), never a
 * code branch, per blueprint Section 33.
 */
@Injectable()
export class S3StorageProvider implements StorageProvider {
  private readonly client: S3Client;
  /**
   * A second client, identical except for its endpoint, used only to
   * compute presigned URLs. `S3_ENDPOINT` is what this process itself
   * dials (in docker-compose, MinIO's container-network address,
   * `http://minio:9000`) -- a URL presigned against that endpoint would be
   * unreachable from a browser on the host, which only knows
   * `http://localhost:9000`. Presigning doesn't make a network call (it's
   * just computing a signature over a canonical request), so a second
   * client configured with the browser-facing endpoint is free to create.
   * In production these are typically the same URL, so `S3_PUBLIC_ENDPOINT`
   * defaults to `S3_ENDPOINT` when unset.
   */
  private readonly presigningClient: S3Client;
  private readonly bucket: string;

  constructor(config: ConfigService) {
    const bucket = config.get<string>('S3_BUCKET');
    if (!bucket) {
      throw new Error('S3_BUCKET must be set when STORAGE_DRIVER=s3');
    }
    this.bucket = bucket;

    const region = config.get<string>('S3_REGION');
    const forcePathStyle = config.get<boolean>('S3_FORCE_PATH_STYLE');
    const credentials = {
      accessKeyId: config.get<string>('S3_ACCESS_KEY_ID') ?? '',
      secretAccessKey: config.get<string>('S3_SECRET_ACCESS_KEY') ?? '',
    };

    this.client = new S3Client({
      region,
      endpoint: config.get<string>('S3_ENDPOINT'),
      forcePathStyle,
      credentials,
    });
    this.presigningClient = new S3Client({
      region,
      endpoint: config.get<string>('S3_PUBLIC_ENDPOINT') ?? config.get<string>('S3_ENDPOINT'),
      forcePathStyle,
      credentials,
    });
  }

  async upload({
    key,
    body,
    contentType,
  }: {
    key: string;
    body: Buffer;
    contentType: string;
  }): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async download(key: string): Promise<Buffer> {
    const result = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    const bytes = await result.Body?.transformToByteArray();
    return Buffer.from(bytes ?? []);
  }

  getSignedDownloadUrl(key: string, expiresInSeconds: number): Promise<string> {
    return getSignedUrl(
      this.presigningClient,
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { expiresIn: expiresInSeconds },
    );
  }
}
