import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'crypto';
import { AuthUser } from '../../common/types/auth-user.type';
import {
  assertBranchAccess,
  resolveAuthorizedBranchIds,
} from '../../common/utils/branch-scope.util';
import { PrismaService } from '../../database/prisma.service';
import { UploadDocumentDto } from './documents.dto';

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);
  private readonly s3: S3Client;
  private readonly bucket: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    this.bucket = this.config.get<string>('MINIO_BUCKET', 'sig-documents');
    this.s3 = new S3Client({
      endpoint: this.config.get<string>('MINIO_ENDPOINT', 'http://localhost:9000'),
      region: this.config.get<string>('MINIO_REGION', 'us-east-1'),
      forcePathStyle: true,
      credentials: {
        accessKeyId: this.config.get<string>('MINIO_ACCESS_KEY', 'sig_minio_admin'),
        secretAccessKey: this.config.get<string>('MINIO_SECRET_KEY', 'sig_minio_secret_change_me'),
      },
    });
  }

  async upload(dto: UploadDocumentDto, user: AuthUser) {
    assertBranchAccess(user, dto.branchId);

    const buffer = Buffer.from(dto.contentBase64, 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_BYTES) {
      throw new BadRequestException({
        code: 'INVALID_FILE_SIZE',
        message: 'El archivo debe tener entre 1 byte y 10 MB.',
      });
    }

    const sha256 = createHash('sha256').update(buffer).digest('hex');
    const safeName = dto.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const objectKey = `${dto.branchId}/${dto.entityType}/${dto.entityId}/${randomUUID()}-${safeName}`;

    try {
      await this.ensureBucketExists();
      await this.s3.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: objectKey,
          Body: buffer,
          ContentType: dto.mimeType,
          Metadata: {
            sha256,
            uploadedBy: user.id,
            entityType: dto.entityType,
            entityId: dto.entityId,
          },
        }),
      );
    } catch (err) {
      this.logger.error(`MinIO upload failed: ${(err as Error).message}`);
      throw new ServiceUnavailableException({
        code: 'DOCUMENT_STORAGE_UNAVAILABLE',
        message: 'El servicio documental (MinIO) no responde temporalmente. Reintente más tarde.',
      });
    }

    return this.prisma.document.create({
      data: {
        branchId: dto.branchId,
        entityType: dto.entityType,
        entityId: dto.entityId,
        bucket: this.bucket,
        objectKey,
        fileName: safeName,
        mimeType: dto.mimeType,
        sizeBytes: buffer.byteLength,
        sha256,
        uploadedById: user.id,
      },
    });
  }

  async list(user: AuthUser, entityType?: string, entityId?: string, branchId?: string) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.document.findMany({
      where: {
        ...(branchIds ? { branchId: { in: branchIds } } : {}),
        ...(entityType ? { entityType } : {}),
        ...(entityId ? { entityId } : {}),
      },
      include: { uploadedBy: { select: { id: true, fullName: true, role: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getDownloadUrl(id: string, user: AuthUser) {
    const doc = await this.prisma.document.findUniqueOrThrow({ where: { id } });
    assertBranchAccess(user, doc.branchId);

    try {
      const url = await getSignedUrl(
        this.s3,
        new GetObjectCommand({ Bucket: doc.bucket, Key: doc.objectKey }),
        { expiresIn: 300 },
      );
      return {
        id: doc.id,
        fileName: doc.fileName,
        mimeType: doc.mimeType,
        sha256: doc.sha256,
        downloadUrl: url,
        expiresInSeconds: 300,
      };
    } catch (err) {
      this.logger.error(`MinIO presign failed: ${(err as Error).message}`);
      throw new ServiceUnavailableException({
        code: 'DOCUMENT_STORAGE_UNAVAILABLE',
        message: 'No se pudo generar enlace de descarga desde MinIO.',
      });
    }
  }

  private async ensureBucketExists(): Promise<void> {
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      await this.s3.send(new CreateBucketCommand({ Bucket: this.bucket }));
    }
  }
}
