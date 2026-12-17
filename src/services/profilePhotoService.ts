import { getSupabaseClient, isSupabaseStorageConfigured } from '../lib/supabase';
import type { SessionMode } from '../rbac';

export const ALLOWED_STORAGE_PHOTO_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const MAX_STORAGE_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB

const EXTENSION_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function buildEmployeeProfilePhotoPath(
  tenantId: string,
  employeeId: string,
  mimeType: string,
  timestampMs = Date.now()
): string {
  const cleanTenant = tenantId.trim();
  const cleanEmployee = employeeId.trim();
  if (!cleanTenant || !/^[a-zA-Z0-9_-]{1,64}$/.test(cleanTenant)) {
    throw new Error('Invalid tenantId for profile photo Storage path.');
  }
  if (!cleanEmployee || !/^[a-zA-Z0-9_-]{1,64}$/.test(cleanEmployee)) {
    throw new Error('Invalid employeeId for profile photo Storage path.');
  }
  const ext = EXTENSION_BY_MIME[mimeType];
  if (!ext) {
    throw new Error('Unsupported image format. Only JPEG, PNG, and WebP are permitted.');
  }
  return `tenants/${cleanTenant}/employees/${cleanEmployee}/profile/avatar-${timestampMs}.${ext}`;
}

export function isAuthorizedEmployeePhotoPath(
  storagePath: string,
  tenantId: string,
  employeeId: string
): boolean {
  const expectedPrefix = `tenants/${tenantId.trim()}/employees/${employeeId.trim()}/profile/`;
  if (!storagePath.startsWith(expectedPrefix)) return false;
  const fileName = storagePath.slice(expectedPrefix.length);
  return Boolean(fileName) && !fileName.includes('..') && /^[a-zA-Z0-9._-]{1,128}$/.test(fileName);
}

export function formatProfilePhotoStorageError(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = String((err as { code?: unknown }).code);
    if (code === 'storage/unauthorized' || code === 'storage/unauthenticated') {
      return 'You are not authorized to update this profile photograph. Confirm your account is verified and ACTIVE.';
    }
    if (code === 'storage/canceled') {
      return 'Photo upload was canceled.';
    }
    if (code === 'storage/retry-limit-exceeded') {
      return 'Network timeout while uploading photograph. Please check your connection and retry.';
    }
    if (code === 'storage/quota-exceeded') {
      return 'Storage quota exceeded. Please contact your administrator.';
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Unable to upload profile photograph. Please try again.';
}

export const DEFAULT_SIGNED_PHOTO_EXPIRY_SECONDS = 300; // 5 minutes
const MIN_SIGNED_EXPIRY_SECONDS = 60;
const MAX_SIGNED_EXPIRY_SECONDS = 3600;

export interface SignedPhotoBucketClient {
  createSignedUrl: (
    path: string,
    expiresIn: number
  ) => Promise<{ data: { signedUrl: string } | null; error: { message?: string } | null }>;
}

const signedUrlCache = new Map<string, { signedUrl: string; expiresAtMs: number }>();

export function clampSignedPhotoExpirySeconds(seconds?: number): number {
  const raw = Number(seconds ?? DEFAULT_SIGNED_PHOTO_EXPIRY_SECONDS);
  if (!Number.isFinite(raw)) return DEFAULT_SIGNED_PHOTO_EXPIRY_SECONDS;
  return Math.min(Math.max(Math.round(raw), MIN_SIGNED_EXPIRY_SECONDS), MAX_SIGNED_EXPIRY_SECONDS);
}

export async function createSignedProfilePhotoUrl(
  storagePath: string,
  options?: {
    expiresInSeconds?: number;
    forceRefresh?: boolean;
    nowMs?: number;
    bucketClient?: SignedPhotoBucketClient;
  }
): Promise<string> {
  const nowMs = options?.nowMs ?? Date.now();
  const expirySeconds = clampSignedPhotoExpirySeconds(options?.expiresInSeconds);

  if (!options?.forceRefresh && !options?.bucketClient) {
    const cached = signedUrlCache.get(storagePath);
    // Refresh 15 seconds before actual expiry
    if (cached && cached.expiresAtMs - 15_000 > nowMs) {
      return cached.signedUrl;
    }
  }

  const bucket = options?.bucketClient ?? getSupabaseClient().storage.from('profile-photos');
  const { data, error } = await bucket.createSignedUrl(storagePath, expirySeconds);
  if (error || !data?.signedUrl) {
    throw new Error(error?.message || 'Unable to create signed URL for profile photograph.');
  }

  if (!options?.bucketClient) {
    signedUrlCache.set(storagePath, {
      signedUrl: data.signedUrl,
      expiresAtMs: nowMs + expirySeconds * 1000,
    });
  }

  return data.signedUrl;
}

export async function uploadEmployeeProfilePhoto(params: {
  sessionMode: SessionMode;
  tenantId: string;
  employeeId: string;
  file: File;
  expiresInSeconds?: number;
  onProgress?: (percent: number) => void;
}): Promise<{ storagePath: string; downloadUrl: string }> {
  const { sessionMode, tenantId, employeeId, file, expiresInSeconds, onProgress } = params;

  if (sessionMode !== 'live') {
    throw new Error('Only live authenticated sessions can upload files to Supabase Storage.');
  }
  if (!isSupabaseStorageConfigured()) {
    throw new Error(
      'Supabase Storage is not configured for this environment. Contact your administrator.'
    );
  }
  if (!ALLOWED_STORAGE_PHOTO_MIME_TYPES.has(file.type)) {
    throw new Error('Unsupported file type. Please choose a JPEG, PNG, or WebP image.');
  }
  if (file.size <= 0 || file.size > MAX_STORAGE_PHOTO_BYTES) {
    throw new Error('Profile photograph must be 2 MB or smaller.');
  }

  const storagePath = buildEmployeeProfilePhotoPath(tenantId, employeeId, file.type);
  const storage = getSupabaseClient().storage.from('profile-photos');
  const { error } = await storage.upload(storagePath, file, {
    contentType: file.type,
    cacheControl: '3600',
    upsert: true,
  });
  if (error) {
    throw new Error(error.message || 'Unable to upload profile photograph.');
  }
  onProgress?.(100);

  const signedUrl = await createSignedProfilePhotoUrl(storagePath, {
    expiresInSeconds,
    forceRefresh: true,
  });
  return { storagePath, downloadUrl: signedUrl };
}

export async function resolveEmployeeProfilePhotoUrl(
  storagePath: string | null | undefined,
  options?: {
    expiresInSeconds?: number;
    forceRefresh?: boolean;
    nowMs?: number;
    bucketClient?: SignedPhotoBucketClient;
  }
): Promise<string | null> {
  if (!storagePath) return null;
  if (!options?.bucketClient && !isSupabaseStorageConfigured()) return null;
  try {
    return await createSignedProfilePhotoUrl(storagePath, options);
  } catch {
    return null;
  }
}

export async function deleteEmployeeProfilePhoto(params: {
  sessionMode: SessionMode;
  storagePath: string;
  tenantId: string;
  employeeId: string;
}): Promise<void> {
  const { sessionMode, storagePath, tenantId, employeeId } = params;
  if (sessionMode !== 'live') {
    throw new Error('Only live authenticated sessions can delete files from Supabase Storage.');
  }
  if (!isSupabaseStorageConfigured()) return;
  if (!isAuthorizedEmployeePhotoPath(storagePath, tenantId, employeeId)) {
    throw new Error('Unauthorized Storage path for profile photo deletion.');
  }
  const { error } = await getSupabaseClient().storage.from('profile-photos').remove([storagePath]);
  if (error) {
    throw new Error(error.message || 'Unable to delete profile photograph.');
  }
}
