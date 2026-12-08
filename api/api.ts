//api/api.ts

import * as SecureStore from "expo-secure-store";
import { File as ExpoFile, Paths as ExpoPaths } from "expo-file-system";

// ─── Config ────────────────────────────────────────────────────────────────
export const BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? "https://api.167.71.231.64.nip.io/api/v1";

// export const BASE_URL = process.env.EXPO_PUBLIC_API_URL;

// console.log("[API BASE URL]", BASE_URL);

const TOKEN_KEY = "auth.accessToken";
const REFRESH_KEY = "auth.refreshToken";

// ─── Token helpers ──────────────────────────────────────────────────────────
export const tokenStore = {
  getToken: () => SecureStore.getItemAsync(TOKEN_KEY),
  setToken: (t: string) => SecureStore.setItemAsync(TOKEN_KEY, t),

  getRefreshToken: () => SecureStore.getItemAsync(REFRESH_KEY),
  setRefreshToken: (t: string) => SecureStore.setItemAsync(REFRESH_KEY, t),

  clear: async () => {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await SecureStore.deleteItemAsync(REFRESH_KEY);
  },
};

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface AssetMediaInput {
  uri?: string;
  url?: string;
  name?: string;
  type?: string;
  publicId?: string | null;
  duration?: number | null;
  existing?: boolean;
  mediaType?: "image" | "video";
  mimeType?: string | null;
  thumbnailUrl?: string | null;
}

export interface AssetImagesInput {
  main: AssetMediaInput | null;
  plate: AssetMediaInput | null;
  details: AssetMediaInput | null;
  odometer: AssetMediaInput | null;
  brand: AssetMediaInput | null;
  other: AssetMediaInput[];
  quick?: AssetMediaInput[];
}

interface JsonRequestOptions {
  method?: Method;
  body?: Record<string, unknown>;
  auth?: boolean;
}

interface FormRequestOptions {
  method?: Method;
  body?: FormData;
  auth?: boolean;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public message: string,
    public data?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function request<T>(
  path: string,
  { method = "GET", body, auth = true }: JsonRequestOptions = {},
  retry = true,
): Promise<T> {
  // const url = `${BASE_URL}${path}`;

  // console.log("[API REQUEST]", {
  //   method,
  //   path,
  //   url,
  // });
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (auth) {
    const token = await tokenStore.getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  let data: any;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (res.status === 401 && auth && retry) {
    try {
      const refreshToken = await tokenStore.getRefreshToken();
      if (!refreshToken) throw new Error("No refresh token");

      const newTokens = await authApi.refreshToken(refreshToken);

      await tokenStore.setToken(newTokens.accessToken);
      await tokenStore.setRefreshToken(newTokens.refreshToken);

      return request<T>(path, { method, body, auth }, false);
    } catch {
      await tokenStore.clear();
      throw new ApiError(401, "Session expired. Please login again.");
    }
  }

  if (!res.ok) {
    const message = data?.message ?? `HTTP ${res.status}`;
    throw new ApiError(res.status, message, data);
  }

  return data as T;
}

export async function requestForm<T>(
  url: string,
  options: {
    method?: string;
    body: FormData;
  },
): Promise<T> {
  const token = await tokenStore.getToken();

  const response = await fetch(`${BASE_URL}${url}`, {
    method: options.method || "POST",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: options.body,
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      typeof data?.message === "string"
        ? data.message
        : (data?.message?.toString() ?? "Invalid request");
    throw new ApiError(response.status, message, data);
  }

  return data;
}

async function uploadFilesInBatches<T>(
  files: UploadFileInput[],
  uploadFn: (file: UploadFileInput) => Promise<T>,
  batchSize = 3,
): Promise<T[]> {
  const results: T[] = [];

  for (let i = 0; i < files.length; i += batchSize) {
    const batch = files.slice(i, i + batchSize);
    const uploaded = await Promise.all(batch.map(uploadFn));
    results.push(...uploaded);
  }

  return results;
}

// ─── Auth endpoints ─────────────────────────────────────────────────────────
export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt?: string;
}

export interface User {
  id: string;
  username: string;
  phone?: string | null;
  name?: string | null;
  companyName?: string;
  role?: "Manager" | "Inspector" | "Valuator" | "company_admin" | string;
  serviceCities?: string[];
  isProfileCompleted?: boolean;
  isPhoneVerified?: boolean;
  isBlocked?: boolean;
}

export interface RequestSignupOtpResponse {
  success: boolean;
  message: string;
  phone: string;
}

export interface VerifySignupOtpResponse {
  success: boolean;
  message: string;
  setupToken: string;
}
export interface LoginResponse {
  accessToken: string;
  refreshToken?: string | null;
  user: User;
}

export interface AuthResponse {
  user: User;
  tokens: AuthTokens;
}

export const authApi = {
  requestSignupOtp: (payload: { phone: string }) =>
    request<RequestSignupOtpResponse>("/auth/signup/request-otp", {
      method: "POST",
      body: payload,
      auth: false,
    }),

  verifySignupOtp: (payload: { phone: string; otp: string }) =>
    request<VerifySignupOtpResponse>("/auth/signup/verify-otp", {
      method: "POST",
      body: payload,
      auth: false,
    }),

  requestResetPasswordOtp: (payload: { phone: string }) =>
    request<{ success: boolean; message: string; phone: string }>(
      "/auth/forgot-password/request-otp",
      {
        method: "POST",
        body: payload,
        auth: false,
      },
    ),

  verifyResetPasswordOtp: (payload: { phone: string; otp: string }) =>
    request<{ success: boolean; message: string; resetToken: string }>(
      "/auth/forgot-password/verify-otp",
      {
        method: "POST",
        body: payload,
        auth: false,
      },
    ),

  resetPassword: (payload: { resetToken: string; password: string }) =>
    request<{ success: boolean; message: string }>(
      "/auth/forgot-password/reset",
      {
        method: "POST",
        body: payload,
        auth: false,
      },
    ),

  deleteAccount: (payload: { phone: string; password: string }) =>
    request<{ success: boolean; message: string }>("/auth/delete-account", {
      method: "POST",
      body: payload,
      auth: false,
    }),

  completeProfile: (payload: { name: string; serviceCities: string[] }) =>
    request<User>("/auth/me/profile", {
      method: "PUT",
      body: payload,
    }),

  setSignupPassword: (payload: {
    setupToken: string;
    password: string;
    role?:
      | "Manager"
      | "Inspector"
      | "Freelance Inspector"
      | "Valuator"
      | "company_admin";
  }) =>
    request<AuthResponse>("/auth/signup/set-password", {
      method: "POST",
      body: payload,
      auth: false,
    }),

  login: (payload: { username: string; password: string }) =>
    request<AuthResponse>("/auth/login", {
      method: "POST",
      body: payload,
      auth: false,
    }),

  refreshToken: (refreshToken: string) =>
    request<AuthTokens>("/auth/refresh", {
      method: "POST",
      body: { refreshToken },
      auth: false,
    }),

  me: () => request<User>("/auth/me"),

  getCompanies: () =>
    request<{ companies: { id: string; name: string | null }[] }>(
      "/auth/companies",
      {
        method: "GET",
      },
    ),

  logout: () =>
    request<void>("/auth/logout", { method: "POST" }).finally(() =>
      tokenStore.clear(),
    ),
};

export async function loginAndSave(
  username: string,
  password: string,
) {
  console.log("[loginAndSave] start", {
    username,
    baseUrl: process.env.EXPO_PUBLIC_API_URL,
  });

  try {
    console.log("[loginAndSave] calling authApi.login");

    const res = await authApi.login({
      username,
      password,
    });

    console.log("[loginAndSave] authApi.login success", {
      userId: res?.user?.id,
      hasAccessToken: !!res?.tokens?.accessToken,
      hasRefreshToken: !!res?.tokens?.refreshToken,
    });

    console.log("[loginAndSave] saving access token");

    await tokenStore.setToken(
      res.tokens.accessToken,
    );

    console.log("[loginAndSave] access token saved");

    if (res.tokens.refreshToken) {
      

      await tokenStore.setRefreshToken(
        res.tokens.refreshToken,
      );

      console.log("[loginAndSave] refresh token saved");
    }

    return res;
  } catch (error: any) {
    console.error("[loginAndSave] failed", {
      name: error?.name,
      message: error?.message,
      status: error?.status,
      response: error?.response,
      baseUrl: process.env.EXPO_PUBLIC_API_URL,
    });

    throw error;
  }
}

export async function setSignupPasswordAndSave(payload: {
  setupToken: string;
  password: string;
  role?: "Manager" | "Inspector" | "Valuator" | "company_admin";
}) {
  const res = await authApi.setSignupPassword(payload);

  await tokenStore.setToken(res.tokens.accessToken);

  if (res.tokens.refreshToken) {
    await tokenStore.setRefreshToken(res.tokens.refreshToken);
  }

  return res;
}

function isRemoteUrl(value?: string | null) {
  const text = String(value || "")
    .trim()
    .toLowerCase();

  return text.startsWith("http://") || text.startsWith("https://");
}
function getExistingUploadedMedia(files?: AssetMediaInput[]) {
  const result = (files || [])
    .filter((file: any, index) => {
      const url = String(file.url || "").trim();
      const uri = String(file.uri || "").trim();

      const shouldKeep =
        file.existing === true ||
        !!file.publicId ||
        isRemoteUrl(url) ||
        isRemoteUrl(uri);

      return shouldKeep;
    })
    .map((file: any) => {
      const remoteUrl = isRemoteUrl(file.url)
        ? file.url
        : isRemoteUrl(file.uri)
          ? file.uri
          : file.url || file.uri;

      return {
        url: remoteUrl,
        publicId: file.publicId ?? null,
        mediaType:
          file.mediaType ??
          (file.type?.startsWith("video/") ||
          file.mimeType?.startsWith("video/")
            ? "video"
            : "image"),
        mimeType: file.mimeType ?? file.type ?? null,
        duration: file.duration ?? null,
        thumbnailUrl: file.thumbnailUrl ?? null,
        existing: true,
      };
    });

  return result;
}
// ─── Projects ───────────────────────────────────────────────────────────────

export interface ProjectCompany {
  id: string;
  name: string | null;
}

export interface ProjectUser {
  id: string;
  username: string | null;
  role: string | null;
}

export interface ProjectLocation {
  id?: string;
  name?: string;
  region?: string;
  city?: string;
  latitude?: number | null;
  longitude?: number | null;
  mapUrl?: string;
  primaryPhone?: string;
  secondaryPhone?: string;
  notes?: string;
  inspectorFiles?: InspectorFile[];
}

export interface ListProjectLocationsResponse {
  locations: ProjectLocation[];
}

export interface UploadedImageInput {
  url: string;
  publicId: string;
}

export interface UploadedVoiceNoteInput {
  url: string;
  publicId: string;
  duration?: number | null;
}

export interface CloudinarySignUploadResponse {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  publicId: string;
  resourceType: "image" | "video";
  target: "asset" | "project";
}

export interface ProjectStats {
  totalAssets: number;
  doneAssets: number;
  incompleteAssets: number;
  assetsWithNotes: number;
  presentAssets: number;
  notPresentAssets: number;
}

export type InspectorFileType =
  | "excel"
  | "pdf"
  | "word"
  | "image"
  | "video"
  | "audio"
  | "other";

export interface InspectorFile {
  id: string;
  name: string;
  type: InspectorFileType;
  url: string;
  uploadedBy: string;
  createdAt: string;
  storage?: "digitalocean" | "cloudinary";
  spacesKey?: string | null;
  publicId?: string | null;
  mimeType?: string | null;
  sizeBytes?: number;
  duration?: number | null;
  thumbnailUrl?: string | null;
  locationIds?: string[];
}

export interface ListInspectorFilesResponse {
  files: InspectorFile[];
}

export interface GetInspectorFileResponse {
  file: InspectorFile;
}

export interface DownloadInspectorFileResponse {
  url: string;
  file: InspectorFile;
}
export interface Project {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  isFavorite: boolean;
  workflowStatus: string;
  companyId: string;
  userId: string;
  company: ProjectCompany | null;
  user: ProjectUser | null;
  stats?: ProjectStats;
  reportType?: string;
  reportData?: Record<string, any>;
  inspectionLocation?: string;
  inspectionMapUrl?: string;
  inspectionDate?: string | null;
  inspectorFiles?: InspectorFile[];

  locations?: ProjectLocation[];

  syncVersion?: number;
  lastSyncedChangeAt?: string | null;
}

export interface UpdateProjectInspectionDetailsResponse {
  project: Project;
}

export interface AddProjectVideoResponse {
  video: InspectorFile;
  project: Project;
}

export interface CreateProjectResponse {
  project: Project;
}

export interface ProjectCompanyOption {
  id: string;
  name: string;
}

export interface ListProjectsResponse {
  projects: Project[];
  companies?: ProjectCompanyOption[];
  selectedCompanyId?: string | null;
}

export const mediaApi = {
  signUpload: (payload: {
    projectId: string;
    mediaType: "image" | "voice" | "video";
    target?: "asset" | "project";
  }) =>
    request<CloudinarySignUploadResponse>("/media/sign-upload", {
      method: "POST",
      body: payload,
    }),
};

type CloudinaryUploadTarget = "asset" | "project";

const CLOUDINARY_CHUNK_THRESHOLD_BYTES = 90 * 1024 * 1024;
const CLOUDINARY_CHUNK_SIZE_BYTES = 8 * 1024 * 1024;
const CLOUDINARY_CHUNK_COPY_BUFFER_BYTES = 512 * 1024;
const CLOUDINARY_CHUNK_MAX_ATTEMPTS = 3;
const CLOUDINARY_CHUNK_RETRY_BASE_DELAY_MS = 750;

type CloudinaryParsedResponse = {
  data: any;
  responseText: string;
  headerError: string | null;
  requestId: string | null;
};

function normalizeLocalFileUri(uri: string): string {
  const trimmed = String(uri || "").trim();

  if (trimmed.startsWith("/")) {
    return `file://${trimmed}`;
  }

  return trimmed;
}

function getReadableLocalFile(uri: string): ExpoFile | null {
  try {
    if (!uri || isRemoteUrl(uri)) return null;

    const file = new ExpoFile(normalizeLocalFileUri(uri));

    if (!file.exists || !Number.isFinite(file.size) || file.size <= 0) {
      return null;
    }

    return file;
  } catch (error: any) {
    console.warn("[Cloudinary local file inspection failed]", {
      message: error?.message,
      uri,
    });

    return null;
  }
}

function createCloudinaryUploadId(): string {
  return [
    "cld",
    Date.now().toString(36),
    Math.random().toString(36).slice(2),
    Math.random().toString(36).slice(2),
  ].join("-");
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readCloudinaryResponse(
  response: Response,
): Promise<CloudinaryParsedResponse> {
  let responseText = "";

  try {
    responseText = await response.text();
  } catch (error: any) {
    throw new ApiError(
      response.status,
      "Cloudinary responded, but its response could not be read",
      {
        stage: "response-read",
        status: response.status,
        message: error?.message,
      },
    );
  }

  let data: any = null;

  if (responseText) {
    try {
      data = JSON.parse(responseText);
    } catch {
      data = null;
    }
  }

  return {
    data,
    responseText,
    headerError:
      response.headers.get("x-cld-error") ||
      response.headers.get("X-Cld-Error"),
    requestId:
      response.headers.get("x-request-id") ||
      response.headers.get("x-cld-request-id"),
  };
}

function getCloudinaryResponseMessage(
  response: Response,
  parsed: CloudinaryParsedResponse,
): string {
  const rawMessage =
    parsed.data?.error?.message ||
    parsed.headerError ||
    parsed.responseText.trim();

  if (response.status === 413) {
    return "The video is too large for a single upload";
  }

  if (rawMessage && !/^\s*<html[\s>]/i.test(rawMessage)) {
    return rawMessage;
  }

  return `Cloudinary upload failed with HTTP ${response.status}`;
}

function appendCloudinarySigningFields(
  form: FormData,
  signData: CloudinarySignUploadResponse,
) {
  form.append("api_key", signData.apiKey);
  form.append("timestamp", String(signData.timestamp));
  form.append("signature", signData.signature);
  form.append("folder", signData.folder);
  form.append("public_id", signData.publicId);
}

function isRetryableCloudinaryStatus(status: number): boolean {
  return (
    status === 0 ||
    status === 408 ||
    status === 420 ||
    status === 429 ||
    status >= 500
  );
}

async function createTemporaryCloudinaryChunk(params: {
  sourceFile: ExpoFile;
  uploadId: string;
  chunkIndex: number;
  start: number;
  endExclusive: number;
}): Promise<ExpoFile> {
  const expectedSize = params.endExclusive - params.start;
  const temporaryFile = new ExpoFile(
    ExpoPaths.cache,
    `cloudinary-${params.uploadId}-${params.chunkIndex}.part`,
  );

  let sourceHandle: ReturnType<ExpoFile["open"]> | null = null;
  let temporaryHandle: ReturnType<ExpoFile["open"]> | null = null;

  try {
    if (temporaryFile.exists) {
      temporaryFile.delete();
    }

    temporaryFile.create({ overwrite: true });

    sourceHandle = params.sourceFile.open();
    temporaryHandle = temporaryFile.open();
    sourceHandle.offset = params.start;

    let remaining = expectedSize;

    while (remaining > 0) {
      const bytesToRead = Math.min(
        CLOUDINARY_CHUNK_COPY_BUFFER_BYTES,
        remaining,
      );
      const bytes = sourceHandle.readBytes(bytesToRead);

      if (bytes.length === 0) {
        throw new Error(
          `Unexpected end of video while preparing chunk ${params.chunkIndex + 1}`,
        );
      }

      temporaryHandle.writeBytes(bytes);
      remaining -= bytes.length;

      // Let React Native render between the small synchronous file operations.
      await delay(0);
    }

    if (temporaryFile.size !== expectedSize) {
      throw new Error(
        `Prepared chunk has ${temporaryFile.size} bytes; expected ${expectedSize}`,
      );
    }

    return temporaryFile;
  } catch (error: any) {
    try {
      if (temporaryFile.exists) {
        temporaryFile.delete();
      }
    } catch {
      // Preserve the original chunk preparation error.
    }

    throw new ApiError(
      0,
      error?.message || "Could not prepare a video chunk",
      {
        stage: "chunk-file-copy",
        chunkIndex: params.chunkIndex,
        start: params.start,
        end: params.endExclusive - 1,
        expectedSize,
        originalError: error,
      },
    );
  } finally {
    try {
      temporaryHandle?.close();
    } catch {
      // The handle may already be closed after a native file error.
    }

    try {
      sourceHandle?.close();
    } catch {
      // The handle may already be closed after a native file error.
    }
  }
}

async function uploadCloudinaryChunk(params: {
  sourceFile: ExpoFile;
  uploadUrl: string;
  signData: CloudinarySignUploadResponse;
  uploadId: string;
  fileName: string;
  mimeType: string;
  start: number;
  endExclusive: number;
  totalBytes: number;
  chunkIndex: number;
  totalChunks: number;
}): Promise<any> {
  let lastError: ApiError | null = null;
  const temporaryChunk = await createTemporaryCloudinaryChunk({
    sourceFile: params.sourceFile,
    uploadId: params.uploadId,
    chunkIndex: params.chunkIndex,
    start: params.start,
    endExclusive: params.endExclusive,
  });

  try {
    for (let attempt = 1; attempt <= CLOUDINARY_CHUNK_MAX_ATTEMPTS; attempt++) {
      try {
        const form = new FormData();
        form.append(
          "file",
          {
            uri: temporaryChunk.uri,
            name: params.fileName,
            type: params.mimeType,
          } as any,
        );
        appendCloudinarySigningFields(form, params.signData);

        const response = await fetch(params.uploadUrl, {
          method: "POST",
          headers: {
            "X-Unique-Upload-Id": params.uploadId,
            "Content-Range":
              `bytes ${params.start}-${params.endExclusive - 1}` +
              `/${params.totalBytes}`,
          },
          body: form,
        });

        const parsed = await readCloudinaryResponse(response);

        if (!response.ok) {
          throw new ApiError(
            response.status,
            getCloudinaryResponseMessage(response, parsed),
            {
              stage: "chunked-upload-response",
              status: response.status,
              statusText: response.statusText,
              requestId: parsed.requestId,
              chunkIndex: params.chunkIndex,
              totalChunks: params.totalChunks,
              start: params.start,
              end: params.endExclusive - 1,
              totalBytes: params.totalBytes,
              response: parsed.data ?? parsed.responseText,
            },
          );
        }

        if (!parsed.data || typeof parsed.data !== "object") {
          throw new ApiError(
            response.status,
            "Cloudinary returned an invalid chunk response",
            {
              stage: "chunked-upload-invalid-response",
              status: response.status,
              chunkIndex: params.chunkIndex,
              totalChunks: params.totalChunks,
              responseText: parsed.responseText,
            },
          );
        }

        return parsed.data;
      } catch (error: any) {
        lastError =
          error instanceof ApiError
            ? error
            : new ApiError(
                0,
                error?.message || "Network failed while uploading a video chunk",
                {
                  stage: "chunked-upload-network",
                  chunkIndex: params.chunkIndex,
                  totalChunks: params.totalChunks,
                  attempt,
                  originalError: error,
                },
              );

        const canRetry =
          attempt < CLOUDINARY_CHUNK_MAX_ATTEMPTS &&
          isRetryableCloudinaryStatus(lastError.status);

        if (!canRetry) {
          break;
        }

        const retryDelay =
          CLOUDINARY_CHUNK_RETRY_BASE_DELAY_MS * 2 ** (attempt - 1);

        console.warn("[Cloudinary chunk retry]", {
          chunk: params.chunkIndex + 1,
          totalChunks: params.totalChunks,
          attempt,
          nextAttempt: attempt + 1,
          retryDelay,
          status: lastError.status,
          message: lastError.message,
        });

        await delay(retryDelay);
      }
    }

    const details = {
      stage: "chunked-upload-failed",
      status: lastError?.status ?? 0,
      message: lastError?.message,
      chunkIndex: params.chunkIndex,
      totalChunks: params.totalChunks,
      start: params.start,
      end: params.endExclusive - 1,
      totalBytes: params.totalBytes,
      originalData: lastError?.data,
    };

    console.error("[Cloudinary chunk upload failed]", details);

    throw new ApiError(
      lastError?.status ?? 0,
      lastError?.message || "Cloudinary chunk upload failed",
      details,
    );
  } finally {
    try {
      if (temporaryChunk.exists) {
        temporaryChunk.delete();
      }
    } catch (cleanupError: any) {
      console.warn("[Cloudinary temporary chunk cleanup failed]", {
        chunk: params.chunkIndex + 1,
        totalChunks: params.totalChunks,
        message: cleanupError?.message,
      });
    }
  }
}

async function uploadLargeVideoToCloudinary(params: {
  sourceFile: ExpoFile;
  uploadUrl: string;
  signData: CloudinarySignUploadResponse;
  fileName: string;
  mimeType: string;
}): Promise<any> {
  const totalBytes = params.sourceFile.size;
  const totalChunks = Math.ceil(totalBytes / CLOUDINARY_CHUNK_SIZE_BYTES);
  const uploadId = createCloudinaryUploadId();
  let finalData: any = null;

  console.log("[Cloudinary chunked upload started]", {
    fileName: params.fileName,
    sizeMB: Number((totalBytes / 1024 / 1024).toFixed(2)),
    chunkSizeMB: CLOUDINARY_CHUNK_SIZE_BYTES / 1024 / 1024,
    totalChunks,
  });

  for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
    const start = chunkIndex * CLOUDINARY_CHUNK_SIZE_BYTES;
    const endExclusive = Math.min(
      start + CLOUDINARY_CHUNK_SIZE_BYTES,
      totalBytes,
    );

    finalData = await uploadCloudinaryChunk({
      ...params,
      uploadId,
      start,
      endExclusive,
      totalBytes,
      chunkIndex,
      totalChunks,
    });

    console.log("[Cloudinary chunk uploaded]", {
      chunk: chunkIndex + 1,
      totalChunks,
      progress: Math.round((endExclusive / totalBytes) * 100),
    });
  }

  if (
    !finalData ||
    finalData.done === false ||
    !finalData.secure_url ||
    !finalData.public_id
  ) {
    const details = {
      stage: "chunked-upload-incomplete",
      totalBytes,
      totalChunks,
      response: finalData,
    };

    console.error("[Cloudinary chunked upload incomplete]", details);

    throw new ApiError(
      502,
      "Cloudinary received all chunks but did not complete the video upload",
      details,
    );
  }

  console.log("[Cloudinary chunked upload completed]", {
    fileName: params.fileName,
    totalChunks,
  });

  return finalData;
}

async function uploadSmallFileToCloudinary(params: {
  file: UploadFileInput;
  uploadUrl: string;
  signData: CloudinarySignUploadResponse;
  fileName: string;
  mimeType: string;
  projectId: string;
  mediaType: "image" | "voice" | "video";
  target: CloudinaryUploadTarget;
}): Promise<any> {
  const form = new FormData();

  form.append(
    "file",
    {
      uri: params.file.uri,
      name: params.fileName,
      type: params.mimeType,
    } as any,
  );

  appendCloudinarySigningFields(form, params.signData);

  let response: Response;

  try {
    response = await fetch(params.uploadUrl, {
      method: "POST",
      body: form,
    });
  } catch (error: any) {
    const message =
      typeof error?.message === "string"
        ? error.message
        : "Unknown network error";

    const details = {
      stage: "network",
      status: 0,
      message,
      errorName: error?.name,
      projectId: params.projectId,
      mediaType: params.mediaType,
      target: params.target,
      fileName: params.fileName,
      mimeType: params.mimeType,
    };

    console.error("[Cloudinary network failure]", details);

    throw new ApiError(
      0,
      `Cloudinary network failure: ${message}`,
      details,
    );
  }

  const parsed = await readCloudinaryResponse(response);

  if (!response.ok) {
    const message = getCloudinaryResponseMessage(response, parsed);

    const details = {
      stage: "cloudinary-response",
      status: response.status,
      statusText: response.statusText,
      message,
      requestId: parsed.requestId,
      projectId: params.projectId,
      mediaType: params.mediaType,
      target: params.target,
      fileName: params.fileName,
      mimeType: params.mimeType,
      response: parsed.data ?? parsed.responseText,
    };

    console.error("[Cloudinary upload failed]", details);

    throw new ApiError(response.status, message, details);
  }

  return parsed.data;
}

function uploadSingleFileToCloudinary(params: {
  file: UploadFileInput;
  projectId: string;
  mediaType: "voice";
  target?: "asset";
}): Promise<UploadedVoiceMedia>;

function uploadSingleFileToCloudinary(params: {
  file: UploadFileInput;
  projectId: string;
  mediaType: "image" | "video";
  target?: "asset";
}): Promise<UploadedAssetMedia>;

function uploadSingleFileToCloudinary(params: {
  file: UploadFileInput;
  projectId: string;
  mediaType: "video";
  target: "project";
}): Promise<UploadedAssetMedia>;

async function uploadSingleFileToCloudinary(params: {
  file: UploadFileInput;
  projectId: string;
  mediaType: "image" | "voice" | "video";
  target?: CloudinaryUploadTarget;
}): Promise<UploadedVoiceMedia | UploadedAssetMedia> {
  const target = params.target ?? "asset";

  const mimeType =
    params.file.type ||
    (params.mediaType === "voice"
      ? "audio/m4a"
      : params.mediaType === "video"
        ? "video/mp4"
        : "image/jpeg");

  const extension =
    params.mediaType === "voice"
      ? ".m4a"
      : params.mediaType === "video"
        ? ".mp4"
        : ".jpg";

  const fileName =
    params.file.name ||
    `${params.mediaType}-${Date.now()}${extension}`;

  /*
   * 1. Get signed upload parameters from the backend.
   */
  let signData: Awaited<ReturnType<typeof mediaApi.signUpload>>;

  try {
    signData = await mediaApi.signUpload({
      projectId: params.projectId,
      mediaType: params.mediaType,
      target,
    });
  } catch (error: any) {
    const details = {
      stage: "signing",
      status: error?.status ?? 0,
      message: error?.message,
      projectId: params.projectId,
      mediaType: params.mediaType,
      target,
      fileName,
    };

    console.error("[Cloudinary signing failed]", details);

    if (error instanceof ApiError) {
      throw error;
    }

    throw new ApiError(
      error?.status ?? 0,
      error?.message || "Could not prepare the Cloudinary upload",
      details,
    );
  }

  /*
   * 2. Validate the signing response.
   *
   * Do not log signData because it contains the upload signature.
   */
  const missingSigningFields = [
    !signData?.apiKey && "apiKey",
    !signData?.timestamp && "timestamp",
    !signData?.signature && "signature",
    !signData?.folder && "folder",
    !signData?.publicId && "publicId",
    !signData?.cloudName && "cloudName",
    !signData?.resourceType && "resourceType",
  ].filter(Boolean);

  if (missingSigningFields.length > 0) {
    const details = {
      stage: "signing-response",
      missingFields: missingSigningFields,
      projectId: params.projectId,
      mediaType: params.mediaType,
      target,
      fileName,
    };

    console.error(
      "[Invalid Cloudinary signing response]",
      details,
    );

    throw new ApiError(
      500,
      `Missing Cloudinary upload information: ${missingSigningFields.join(", ")}`,
      details,
    );
  }

  /*
   * 3. Select the upload strategy.
   *
   * Cloudinary rejects files larger than 100 MB when they are sent in one
   * request. Start chunking at 90 MB so multipart overhead never gets close
   * to that boundary. Images, voice notes and smaller videos keep using the
   * existing single-request upload.
   */
  const uploadUrl =
    `https://api.cloudinary.com/v1_1/${signData.cloudName}` +
    `/${signData.resourceType}/upload`;

  const sourceFile =
    params.mediaType === "video"
      ? getReadableLocalFile(params.file.uri)
      : null;

  const shouldUseChunkedUpload =
    params.mediaType === "video" &&
    !!sourceFile &&
    sourceFile.size >= CLOUDINARY_CHUNK_THRESHOLD_BYTES;

  let data: any;

  if (shouldUseChunkedUpload && sourceFile) {
    data = await uploadLargeVideoToCloudinary({
      sourceFile,
      uploadUrl,
      signData,
      fileName,
      mimeType,
    });
  } else {
    try {
      data = await uploadSmallFileToCloudinary({
        file: params.file,
        uploadUrl,
        signData,
        fileName,
        mimeType,
        projectId: params.projectId,
        mediaType: params.mediaType,
        target,
      });
    } catch (error: any) {
      /*
       * If file-size inspection underestimated the request or a provider-side
       * limit is lower than expected, transparently retry a readable video by
       * switching to the chunked protocol after a 413 response.
       */
      if (
        error instanceof ApiError &&
        error.status === 413 &&
        params.mediaType === "video" &&
        sourceFile
      ) {
        console.warn(
          "[Cloudinary switching to chunked upload after HTTP 413]",
          {
            fileName,
            sizeMB: Number((sourceFile.size / 1024 / 1024).toFixed(2)),
          },
        );

        data = await uploadLargeVideoToCloudinary({
          sourceFile,
          uploadUrl,
          signData,
          fileName,
          mimeType,
        });
      } else if (
        error instanceof ApiError &&
        error.status === 413 &&
        params.mediaType === "video"
      ) {
        throw new ApiError(
          413,
          "The video is too large and its local file could not be opened for chunked upload",
          {
            stage: "chunked-upload-file-unavailable",
            fileName,
            fileUri: params.file.uri,
            originalError: error.data,
          },
        );
      } else {
        throw error;
      }
    }
  }

  /*
   * 4. Validate the successful response.
   */
  if (!data?.secure_url || !data?.public_id) {
    const details = {
      stage: "invalid-success-response",
      fileName,
      mediaType: params.mediaType,
      response: data,
    };

    console.error(
      "[Invalid Cloudinary success response]",
      details,
    );

    throw new ApiError(
      502,
      "Cloudinary completed the upload but returned no media URL",
      details,
    );
  }

  /*
   * 5. Return voice-note data.
   */
  if (params.mediaType === "voice") {
    return {
      url: data.secure_url,
      publicId: data.public_id,
      duration:
        typeof data.duration === "number"
          ? Math.round(data.duration)
          : null,
    };
  }

  /*
   * 6. Return image or video data.
   */
  const uploadedMediaType: "image" | "video" =
    params.mediaType === "video" ? "video" : "image";

  return {
    url: data.secure_url,
    publicId: data.public_id,
    mediaType: uploadedMediaType,
    mimeType,
    duration:
      uploadedMediaType === "video" &&
      typeof data.duration === "number"
        ? Math.round(data.duration)
        : null,
    thumbnailUrl:
      uploadedMediaType === "video"
        ? data.secure_url.replace(
            "/video/upload/",
            "/video/upload/so_1,f_jpg,q_auto/",
          )
        : null,
    existing: true,
  };
}

export const projectApi = {
  create: (payload: { name: string }) =>
    request<CreateProjectResponse>("/projects", {
      method: "POST",
      body: payload,
    }),


list: (companyId?: string, search?: string) => {
  const params = new URLSearchParams();

  if (companyId?.trim()) {
    params.set("companyId", companyId.trim());
  }

  if (search?.trim()) {
    params.set("search", search.trim());
  }

  const queryString = params.toString();

  return request<ListProjectsResponse>(
    `/projects${queryString ? `?${queryString}` : ""}`,
    {
      method: "GET",
    },
  );
},


  offlineManifest: (projectId: string) =>
    request<OfflineManifestResponse>(
      `/projects/${projectId}/offline-manifest`,
      {
        method: "GET",
      },
    ),

  offlineChanges: (projectId: string, sinceVersion = 0) =>
    request<OfflineChangesResponse>(
      `/projects/${projectId}/offline-changes?sinceVersion=${encodeURIComponent(
        String(sinceVersion),
      )}`,
      {
        method: "GET",
      },
    ),

  updateProjectWorkflow: (
    projectId: string,
    payload: {
      workflowStatus?: "new" | "done";
      isFavorite?: boolean;
    },
  ) =>
    request<{ project: Project }>(`/projects/${projectId}/workflow`, {
      method: "PATCH",
      body: payload,
    }),

  updateInspectionDetails: (
    projectId: string,
    payload: {
      inspectionLocation?: string;
      inspectionMapUrl?: string;
      inspectionDate?: string | null;
    },
  ) =>
    request<UpdateProjectInspectionDetailsResponse>(
      `/projects/${projectId}/inspection-details`,
      {
        method: "PATCH",
        body: payload,
      },
    ),

  addProjectVideo: async (payload: {
    projectId: string;
    video: UploadFileInput;
    name?: string;
    locationIds?: string[];
  }) => {
    const uploaded = await uploadSingleFileToCloudinary({
      file: payload.video,
      projectId: payload.projectId,
      mediaType: "video",
      target: "project",
    });

    return request<AddProjectVideoResponse>(
      `/projects/${payload.projectId}/videos`,
      {
        method: "POST",
        body: {
          publicId: uploaded.publicId,
          name:
            payload.name?.trim() || payload.video.name || "project-video.mp4",
          locationIds: payload.locationIds ?? [],
        },
      },
    );
  },

  listInspectorFiles: (projectId: string) =>
    request<ListInspectorFilesResponse>(
      `/projects/${projectId}/inspector-files`,
      {
        method: "GET",
      },
    ),

  getInspectorFile: (projectId: string, fileId: string) =>
    request<GetInspectorFileResponse>(
      `/projects/${projectId}/inspector-files/${fileId}`,
      {
        method: "GET",
      },
    ),

  downloadInspectorFile: (projectId: string, fileId: string) =>
    request<DownloadInspectorFileResponse>(
      `/projects/${projectId}/inspector-files/${fileId}/download`,
      {
        method: "GET",
      },
    ),
  listLocations: (projectId: string) =>
    request<ListProjectLocationsResponse>(`/projects/${projectId}/locations`, {
      method: "GET",
    }),
};

export interface FolderItem {
  id: string;
  name: string;
  parentId: string | null;
  projectId: string;
  createdAt: string;
  createdBy: {
    id: string;
    fullName: string;
    email: string;
  };
}

export interface DeleteAssetResponse {
  success: boolean;
  message: string;
}

export interface AssetImageItem {
  id?: string;
  url?: string;
  uri?: string;

  name?: string;
  type?: string;

  publicId?: string | null;
  createdAt?: string;

  existing?: boolean;

  mediaType?: "image" | "video";
  mimeType?: string | null;
  duration?: number | null;
  thumbnailUrl?: string | null;
}

export interface StructuredAssetImages {
   main: AssetImageItem | null;
  plate: AssetImageItem | null;
  details: AssetImageItem | null;
  odometer: AssetImageItem | null;
  brand: AssetImageItem | null;
  other: AssetImageItem[];
  quick?: AssetImageItem[];
}

export interface AssetVoiceNoteItem {
  id: string;
  url: string;
  publicId: string | null;
  duration: number | null;
  createdAt: string;
}

type UploadedVoiceMedia = {
  url: string;
  publicId: string;
  duration: number | null;
};

type UploadedAssetMedia = AssetMediaInput & {
  url: string;
  publicId: string;
  mediaType: "image" | "video";
};

export type AssetCondition = string | null;
export interface AssetItem {
  id: string;
  name: string;

  val_tech_id: number | null;
  client_code: string | null;
  employer: string | null;

  categoryId: string | null;
  category: string | null;

  typeId: string | null;
  type: string | null;

  nameId: string | null;

  // old: folderId
  parent: string | null;

  projectId: string;
  createdAt: string;
  updatedAt: string;
  // updatedAt?: string | null;
  code?: string | null;

  rawData: Record<string, any> | null;

  condition: AssetCondition;

  // Main category
  assetType: "vehicle" | "other";

  inspectionType?: "quick" | "detailed";

 normalizedData: Record<string, any>;

newAssetLocation: string | null;

  quantity: number;

  brand: string | null;
  model: string | null;
  manufactureYear: string | null;
  kilometersDriven: string | null;

  hasNotes: boolean;
  notes: string | null;

  isDone: boolean;
  isPresent: boolean;

  createdBy: {
    id: string;
    fullName: string;
    email: string;
  };

  images: StructuredAssetImages | AssetImageItem[];
  voiceNotes: AssetVoiceNoteItem[];
}

export interface OfflineManifestResponse {
  projectId: string;
  syncVersion: number;
  updatedAt: string | null;
  lastSyncedChangeAt: string | null;
}

export interface OfflineChangesResponse {
  projectId: string;
  syncVersion: number;
  updatedAt: string | null;
  lastSyncedChangeAt: string | null;
  hasChanges: boolean;
  project: Project | null;
  folders: FolderItem[];
  assets: AssetItem[];
  deletedFolders: string[];
  deletedAssets: string[];
}

export interface ProjectContentsResponse {
  parentId: string | null;
  folders: FolderItem[];
  assets: AssetItem[];
}

export interface CreateFolderResponse {
  folder: FolderItem;
}

export interface CreateAssetResponse {
  asset: AssetItem;
}

export interface GetAssetByCodeResponse {
  asset: AssetItem;
}

export interface UpdateAssetResponse {
  asset: AssetItem;
}

export interface RecentAssetsResponse {
  assets: AssetItem[];
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
}

export interface MarkAssetUsedResponse {
  asset: AssetItem;
}


export interface ConditionsResponse {
  conditions: string[];
}

export interface EmployersResponse {
  employers: string[];
}

export interface AssetLocationOption {
  value: string;
  source: "normalizedData" | "newAssetLocation";
}

export interface AssetLocationsResponse {
  locations: AssetLocationOption[];
}

export interface UploadFileInput {
  uri: string;
  name: string;
  type: string;
}

function getLocalUploadFiles(files?: AssetMediaInput[]): UploadFileInput[] {
  const result = (files || [])
    .filter((file: any, index) => {
      const uri = String(file.uri || "").trim();
      const url = String(file.url || "").trim();

      const shouldUpload =
        !!uri &&
        file.existing !== true &&
        !file.publicId &&
        !isRemoteUrl(url) &&
        !isRemoteUrl(uri);

      return shouldUpload;
    })
    .map((file) => ({
      uri: file.uri!,
      name: file.name || `file_${Date.now()}`,
      type: file.type || file.mimeType || "application/octet-stream",
    }));

  return result;
}

function isVideoFile(file: UploadFileInput) {
  return (
    file.type?.startsWith("video/") ||
    file.name?.toLowerCase().endsWith(".mp4") ||
    file.name?.toLowerCase().endsWith(".mov")
  );
}

export interface AdvancedRawDataKeysResponse {
  keys: string[];
}

const normalizeAssetType = (
  assetType?: "vehicle" | "other" | "Vehicle" | "Other",
): "vehicle" | "other" | undefined => {
  if (!assetType) return undefined;
  return String(assetType).toLowerCase() === "vehicle" ? "vehicle" : "other";
};

const normalizeQuantity = (
  value?: number | string | null,
): number | undefined => {
  if (value === undefined || value === null || value === "") return undefined;

  const numberValue = Number(value);

  if (!Number.isFinite(numberValue) || numberValue < 1) {
    return undefined;
  }

  return Math.floor(numberValue);
};



const normalizeCondition = (value?: string | null): string | undefined => {
  const text = String(value || "").trim();
  return text || undefined;
};

const normalizeRawData = (rawData?: Record<string, any> | null) => {
  return rawData && typeof rawData === "object" && !Array.isArray(rawData)
    ? rawData
    : {};
};

const normalizeNormalizedData = (
  normalizedData?: Record<string, any> | null,
) => {
  return normalizedData &&
    typeof normalizedData === "object" &&
    !Array.isArray(normalizedData)
    ? normalizedData
    : {};
};

const normalizeAssetLocation = (
  value?: string | null,
): string | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null) return null;

  const text = String(value).trim();

  return text || null;
};

const getPayloadQuantity = (payload: {
  quantity?: number | string | null;
  rawData?: Record<string, any> | null;
}) => {
  const rawData = normalizeRawData(payload.rawData);

  return normalizeQuantity(payload.quantity ?? rawData.quantity);
};



type FixedAssetImageSlot ="main" | "plate" | "details" | "odometer" | "brand";

const createEmptyAssetImages = (): AssetImagesInput => ({
   main: null,
  plate: null,
  details: null,
  odometer: null,
  brand: null,
  other: [],
  quick: [],
});

const normalizeAssetImagesInput = (
  images?: AssetImagesInput | AssetMediaInput[] | null,
): AssetImagesInput => {
  if (!images) return createEmptyAssetImages();

  if (Array.isArray(images)) {
    return {
      ...createEmptyAssetImages(),
      other: images.filter(Boolean),
    };
  }

  return {
    main: images.main || null,
    plate: images.plate || null,
    details: images.details || null,
    odometer: images.odometer || null,
    brand: images.brand || null,
    other: Array.isArray(images.other) ? images.other.filter(Boolean) : [],
    quick: Array.isArray(images.quick) ? images.quick.filter(Boolean) : [],
  };
};

const isExistingAssetMedia = (media?: AssetMediaInput | null) => {
  if (!media) return false;

  return (
    media.existing === true ||
    !!media.publicId ||
    isRemoteUrl(media.url) ||
    isRemoteUrl(media.uri)
  );
};

const normalizeExistingAssetMedia = (
  media: AssetMediaInput,
): AssetMediaInput => {
  const existing = getExistingUploadedMedia([media])[0];

  return (
    existing || {
      ...media,
      url: media.url || media.uri,
      existing: true,
    }
  );
};

const uploadOneAssetMedia = async (
  media: AssetMediaInput | null,
  projectId: string,
): Promise<AssetMediaInput | null> => {
  if (!media) return null;

  if (isExistingAssetMedia(media)) {
    return normalizeExistingAssetMedia(media);
  }

  const localFile = getLocalUploadFiles([media])[0];

  if (!localFile) {
    return null;
  }

  const mediaType: "image" | "video" = isVideoFile(localFile)
    ? "video"
    : "image";

  return uploadSingleFileToCloudinary({
    file: localFile,
    projectId,
    mediaType,
  });
};

const resolveStructuredAssetImages = async (
  images: AssetImagesInput | AssetMediaInput[] | null | undefined,
  projectId: string,
): Promise<AssetImagesInput> => {
  const normalized = normalizeAssetImagesInput(images);
  const slots: FixedAssetImageSlot[] = [
    "main",
    "plate",
    "details",
    "odometer",
    "brand",
  ];

  const fixedEntries = await Promise.all(
    slots.map(
      async (slot) =>
        [slot, await uploadOneAssetMedia(normalized[slot], projectId)] as const,
    ),
  );

  const uploadMediaList = async (items: AssetMediaInput[] = []) => {
    const resolved: Array<AssetMediaInput | null> = [];

    for (let index = 0; index < items.length; index += 3) {
      const batch = items.slice(index, index + 3);
      const uploadedBatch = await Promise.all(
        batch.map((media) => uploadOneAssetMedia(media, projectId)),
      );

      resolved.push(...uploadedBatch);
    }

    return resolved.filter((media): media is AssetMediaInput =>
      Boolean(media),
    );
  };

  const resolvedOther = await uploadMediaList(normalized.other);
  const resolvedQuick = await uploadMediaList(normalized.quick || []);

  const result = createEmptyAssetImages();

  fixedEntries.forEach(([slot, media]) => {
    result[slot] = media;
  });

  result.other = resolvedOther;
  result.quick = resolvedQuick;

  return result;
};

export const projectContentApi = {
  createFolder: (payload: {
    projectId: string;
    name: string;
    parentId?: string | null;
  }) =>
    request<CreateFolderResponse>(`/projects/${payload.projectId}/folders`, {
      method: "POST",
      body: {
        name: payload.name,
        parentId: payload.parentId ?? null,
      },
    }),



    getProjectEmployers: (projectId: string) =>
  request<EmployersResponse>(
    `/projects/${projectId}/assets/employers`,
    {
      method: "GET",
    },
  ),

  getProjectConditions: (projectId: string) =>
    request<ConditionsResponse>(`/projects/${projectId}/assets/conditions`, {
      method: "GET",
    }),


getProjectAssetLocations: (
  projectId: string,
  parent?: string | null,
) => {
  const params = new URLSearchParams();

  if (parent !== undefined) {
    params.set("parent", parent ?? "");
  }

  const qs = params.toString();

  return request<AssetLocationsResponse>(
    `/projects/${projectId}/assets/locations${qs ? `?${qs}` : ""}`,
    {
      method: "GET",
    },
  );
},

getRecentAssets: (
  projectId: string,
  page = 1,
  limit = 10,
) => {
  const params =
    new URLSearchParams();

  params.set(
    "page",
    String(page),
  );

  params.set(
    "limit",
    String(limit),
  );

  return request<RecentAssetsResponse>(
    `/projects/${projectId}/assets/recent?${params.toString()}`,
    {
      method: "GET",
    },
  );
},

  createAsset: async (payload: {
    projectId: string;
    name: string;
    client_code?: string | null;
    employer?: string | null;

    categoryId?: string | null;
category?: string | null;

typeId?: string | null;
type?: string | null;

nameId?: string | null;
    parent?: string | null;
    folderId?: string | null;

    rawData?: Record<string, any> | null;
   normalizedData?: Record<string, any> | null;

newAssetLocation?: string | null;
    quantity?: number | string | null;

    images?: AssetImagesInput;
    voiceNotes?: AssetMediaInput[];

    condition?: string | null;
    assetType?: "vehicle" | "other" | "Vehicle" | "Other";
    inspectionType?: "quick" | "detailed";

    brand?: string | null;
    model?: string | null;
    code?: string | null;
    manufactureYear?: string | null;
    kilometersDriven?: string | null;

    isDone?: boolean;
    isPresent?: boolean;

    notes?: string | null;
  }) => {
    const resolvedImages = await resolveStructuredAssetImages(
      payload.images,
      payload.projectId,
    );

    const localVoiceNotes = getLocalUploadFiles(payload.voiceNotes);
    const uploadedVoiceNotes = await uploadFilesInBatches(
      localVoiceNotes,
      (voice) =>
        uploadSingleFileToCloudinary({
          file: voice,
          projectId: payload.projectId,
          mediaType: "voice",
        }),
      2,
    );

    const resolvedParentSubProjectId =
      payload.parent ?? payload.folderId ?? null;

    const rawData = normalizeRawData(payload.rawData);

    const quantity = getPayloadQuantity(payload);
   const finalRawData = {
  ...rawData,
  ...(quantity !== undefined
    ? { quantity }
    : {}),
};

const normalizedData =
  normalizeNormalizedData(
    payload.normalizedData,
  );

const newAssetLocation =
  normalizeAssetLocation(
    payload.newAssetLocation,
  );

    return request<CreateAssetResponse>(
      `/projects/${payload.projectId}/assets`,
      {
        method: "POST",

        body: {
          name: payload.name,
          client_code:
  payload.client_code?.trim() || null,

employer:
  payload.employer?.trim() || null,
          parent: resolvedParentSubProjectId,
          categoryId: payload.categoryId?.trim() || null,
category: payload.category?.trim() || null,

typeId: payload.typeId?.trim() || null,
type: payload.type?.trim() || null,

nameId: payload.nameId?.trim() || null,

          condition: normalizeCondition(payload.condition),
          assetType: normalizeAssetType(payload.assetType) ?? "other",
          inspectionType:
            payload.inspectionType === "quick" ? "quick" : "detailed",

          normalizedData,

newAssetLocation:
  newAssetLocation ?? null,
          quantity,
          rawData: finalRawData,

          brand: payload.brand?.trim() || null,
          model: payload.model?.trim() || null,
          code: payload.code?.trim() || null,
          manufactureYear: payload.manufactureYear?.trim() || null,
          kilometersDriven: payload.kilometersDriven?.trim() || null,

          isDone: payload.isDone ?? false,
          isPresent: payload.isPresent ?? true,

          notes: payload.notes?.trim() || null,

          images: resolvedImages,
          voiceNotes: uploadedVoiceNotes,
        },
      },
    );
  },
  getAssetByCode: async (projectId: string, code: string) => {
    return request<GetAssetByCodeResponse>(
      `/projects/${projectId}/assets/by-code?code=${encodeURIComponent(code)}`,
      {
        method: "GET",
      },
    );
  },

  listContents: (
    projectId: string,
    parentId?: string | null,
    filter?: "all" | "done" | "incomplete" | "not_present",
    search?: string,
  ) => {
    const params = new URLSearchParams();

    const cleanSearch = search?.trim();

    // Search whole project, not current folder
    if (!cleanSearch && parentId) {
      params.set("parentId", parentId);
    }

    if (filter && filter !== "all") {
      params.set("filter", filter);
    }

    if (cleanSearch) {
      params.set("search", cleanSearch);
    }

    const qs = params.toString();

    return request<ProjectContentsResponse>(
      `/projects/${projectId}/contents${qs ? `?${qs}` : ""}`,
      {
        method: "GET",
      },
    );
  },
  toggleAssetDone: (projectId: string, assetId: string, isDone: boolean) =>
    request(`/projects/${projectId}/assets/${assetId}/toggle-done`, {
      method: "PATCH",
      body: { isDone },
    }),

markAssetUsed: (
  projectId: string,
  assetId: string,
) =>
  request(
    `/projects/${projectId}/assets/${assetId}/used`,
    {
      method: "PATCH",
    },
  ),

  updateAsset: async (payload: {
    assetId: string;
    projectId: string;
    name?: string | null;

      client_code?: string | null;
  employer?: string | null;

     categoryId?: string | null;
  category?: string | null;

  typeId?: string | null;
  type?: string | null;

  nameId?: string | null;

    rawData?: Record<string, any> | null;
    normalizedData?: Record<string, any> | null;

newAssetLocation?: string | null;
    quantity?: number | string | null;

    images?: AssetImagesInput;
    voiceNotes?: AssetMediaInput[];

    condition?: string | null;
    assetType?: "vehicle" | "other" | "Vehicle" | "Other";
    inspectionType?: "quick" | "detailed";

    brand?: string | null;
    model?: string | null;
    code?: string | null;
    manufactureYear?: string | null;
    kilometersDriven?: string | null;

    notes?: string | null;

    isDone?: boolean;
    isPresent?: boolean;
  }) => {
    const resolvedImages =
  payload.images === undefined
    ? undefined
    : await resolveStructuredAssetImages(
        payload.images,
        payload.projectId,
      );

    const localVoiceNotes = getLocalUploadFiles(payload.voiceNotes);
    const uploadedVoiceNotes = await uploadFilesInBatches(
      localVoiceNotes,
      (voice) =>
        uploadSingleFileToCloudinary({
          file: voice,
          projectId: payload.projectId,
          mediaType: "voice",
        }),
      2,
    );

   

    const quantity = getPayloadQuantity(payload);
const rawData =
  payload.rawData === undefined
    ? undefined
    : normalizeRawData(
        payload.rawData,
      );

const finalRawData =
  rawData === undefined
    ? undefined
    : {
        ...rawData,
        ...(quantity !== undefined
          ? { quantity }
          : {}),
      };

const normalizedData =
  payload.normalizedData === undefined
    ? undefined
    : normalizeNormalizedData(
        payload.normalizedData,
      );

const newAssetLocation =
  normalizeAssetLocation(
    payload.newAssetLocation,
  );

    return request<UpdateAssetResponse>(`/projects/assets/${payload.assetId}`, {
      method: "PATCH",
      body: {
        name: payload.name,
        client_code:
  payload.client_code === undefined
    ? undefined
    : payload.client_code?.trim() || null,

employer:
  payload.employer === undefined
    ? undefined
    : payload.employer?.trim() || null,

        categoryId: payload.categoryId,
category: payload.category,

typeId: payload.typeId,
type: payload.type,

nameId: payload.nameId,

        condition: normalizeCondition(payload.condition),
        assetType: normalizeAssetType(payload.assetType),
        inspectionType: payload.inspectionType,

        normalizedData,

newAssetLocation,
        quantity,
        rawData: finalRawData,

        brand: payload.brand,
        model: payload.model,
        code: payload.code,
        manufactureYear: payload.manufactureYear,
        kilometersDriven: payload.kilometersDriven,

        notes: payload.notes,

        isDone: payload.isDone,
        isPresent: payload.isPresent,

        images: resolvedImages,

        voiceNotes: uploadedVoiceNotes,
      },
    });
  },

  deleteAsset: (assetId: string) =>
    request<DeleteAssetResponse>(`/projects/assets/${assetId}`, {
      method: "DELETE",
    }),

  advancedGetRawDataKeys: (projectId: string) => {
    return request<AdvancedRawDataKeysResponse>(
      `/projects/${projectId}/contents/advanced-keys`,
      { method: "GET" },
    );
  },

  advancedGetRawDataKeyValues: (projectId: string, key: string) => {
    const params = new URLSearchParams();
    params.set("key", key);

    return request<{ values: string[] }>(
      `/projects/${projectId}/contents/advanced-key-values?${params.toString()}`,
      {
        method: "GET",
      },
    );
  },

  advancedSearchContents: (
    projectId: string,
    filters?: { key: string; value: string }[] | null,
    search?: string,
    filter?: "all" | "done" | "incomplete" | "not_present",
    page = 1,
    limit = 15,
  ) => {
    const params = new URLSearchParams();

    if (filters?.length) {
      params.set("filters", JSON.stringify(filters));
    }

    const cleanSearch = search?.trim();

    if (cleanSearch) {
      params.set("search", cleanSearch);
    }

    if (filter && filter !== "all") {
      params.set("filter", filter);
    }

    params.set("page", String(page));
    params.set("limit", String(limit));

    return request<ProjectContentsResponse>(
      `/projects/${projectId}/contents/advanced-search?${params.toString()}`,
      {
        method: "GET",
      },
    );
  },
};

// ─── Transactions ───────────────────────────────────────────────────────────

export type TransactionMediaType = "image" | "video";

export interface TransactionBuildingCondition {
  status?:
    | "Completion %"
    | "Other"
    | "Under Construction"
    | "Used"
    | "New"
    | string;
  completionPct?: number | null;
  otherText?: string | null;
}

export interface SearchCompanyTransactionsResponse
  extends PaginatedCompanyTransactionsResponse {}

export interface TransactionAvailableServices {
  electricity?: boolean;
  electricityUnits?: number | null;
  sanitaryDrainage?: boolean;
  telephoneLine?: boolean;
  waterMetersCount?: number | null;
  electricityMetersCount?: number | null;
}

export interface UpdateTransactionInspectionPayload {
  buildingCondition?: TransactionBuildingCondition;
  surroundingEnvironment?: string[];
  availableServices?: TransactionAvailableServices;
  propertyType?: string;
}

export interface TransactionMediaItem {
  id: string;
  transactionId: string;
  mediaType: TransactionMediaType;
  name?: string;
  originalName?: string;
  url: string;
  publicId: string;
  mimeType?: string | null;
  size?: number | null;
  duration?: number | null;
  width?: number | null;
  height?: number | null;
  thumbnailUrl?: string | null;
  sortIndex?: number;
  uploadedAt?: string;
  updatedAt?: string;
}

export interface TransactionItem {
  id: string;
  _id?: string;

  assignmentNumber?: string;
  authorizationNumber?: string;
  assignmentDate?: string;

  valuationPurpose?: string;
  intendedUse?: string;
  valuationBasis?: string;
  ownershipType?: string;
  valuationHypothesis?: string;

  clientId?: string;
  branch?: string;
  templateId?: string;

  companyId?: string;
  createdByUserId?: string;

  isCompleted?: boolean;
  isOpened?: boolean;
  lastSyncedAt?: string | null;

  templateFieldValues?: Record<string, any>;
  evalData?: Record<string, any>;

  priority?: string;
  attachmentsCount?: number;
  imagesCount?: number;

  media?: TransactionMediaItem[];

  createdAt?: string;
  updatedAt?: string;
}

export interface PaginatedCompanyTransactionsResponse {
  success: boolean;
  companyId: string;
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
  transactions: TransactionItem[];
}

export interface OfflineTransactionDownloadResponse {
  success: boolean;
  companyId: string;
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
  transactions: TransactionItem[];
}

export interface OfflineMediaResponse {
  success: boolean;
  total: number;
  data: TransactionMediaItem[];
}

export interface MarkTransactionOpenedResponse {
  success: boolean;
  message: string;
  data: TransactionItem;
}

export interface AddTransactionMediaResponse {
  success: boolean;
  message: string;
  data: TransactionMediaItem[];
}

export interface ListTransactionMediaResponse {
  success: boolean;
  data: TransactionMediaItem[];
}

export interface DeleteTransactionMediaResponse {
  success: boolean;
  message: string;
  data: TransactionMediaItem;
}

export interface UpdateTransactionInspectionResponse {
  success: boolean;
  message: string;
  data: any;
}

function getTransactionLocalMedia(
  files?: AssetMediaInput[],
): UploadFileInput[] {
  return getLocalUploadFiles(files);
}

export const transactionApi = {
  listCompany: (params?: { page?: number; limit?: number }) => {
    const page = params?.page ?? 1;
    const limit = params?.limit ?? 10;

    return request<PaginatedCompanyTransactionsResponse>(
      `/transactions/company?page=${page}&limit=${limit}`,
      {
        method: "GET",
      },
    );
  },

  downloadCompany: (params?: { page?: number; limit?: number }) => {
    const page = params?.page ?? 1;
    const limit = params?.limit ?? 10;

    return request<OfflineTransactionDownloadResponse>(
      `/transactions/company/download?page=${page}&limit=${limit}`,
      {
        method: "GET",
      },
    );
  },

  getOfflineMedia: (transactionIds: string[]) =>
    request<OfflineMediaResponse>("/transactions/media/offline", {
      method: "POST",
      body: { transactionIds },
    }),

  markOpened: (transactionId: string) =>
    request<MarkTransactionOpenedResponse>(
      `/transactions/${transactionId}/open`,
      {
        method: "PATCH",
      },
    ),

  searchCompany: (params: {
    assignmentNumber: string;
    page?: number;
    limit?: number;
  }) => {
    const page = params.page ?? 1;
    const limit = params.limit ?? 10;
    const assignmentNumber = encodeURIComponent(params.assignmentNumber.trim());

    return request<SearchCompanyTransactionsResponse>(
      `/transactions/company/search?assignmentNumber=${assignmentNumber}&page=${page}&limit=${limit}`,
      {
        method: "GET",
      },
    );
  },

  updateInspectionData: (
    transactionId: string,
    payload: UpdateTransactionInspectionPayload,
  ) =>
    request<UpdateTransactionInspectionResponse>(
      `/transactions/${transactionId}/inspection-data`,
      {
        method: "PATCH",
        body: payload as Record<string, unknown>,
      },
    ),

  addMedia: async (payload: {
    transactionId: string;
    media: AssetMediaInput[];
  }) => {
    const localMedia = getTransactionLocalMedia(payload.media);

    if (localMedia.length === 0) {
      return {
        success: true,
        message: "No new media to upload",
        data: [],
      } satisfies AddTransactionMediaResponse;
    }

    const localImages = localMedia.filter((file) => !isVideoFile(file));
    const localVideos = localMedia.filter(isVideoFile);

    const uploadedImages = await uploadFilesInBatches(
      localImages,
      async (image) => {
        const uploaded = await uploadSingleFileToCloudinary({
          file: image,
          projectId: payload.transactionId,
          mediaType: "image",
        });

        return {
          ...uploaded,
          mediaType: "image" as const,
          name: image.name,
          originalName: image.name,
          localId: (image as any).localId,
        };
      },
      3,
    );

    const uploadedVideos = await uploadFilesInBatches(
      localVideos,
      async (video) => {
        const uploaded = await uploadSingleFileToCloudinary({
          file: video,
          projectId: payload.transactionId,
          mediaType: "video",
        });

        return {
          ...uploaded,
          mediaType: "video" as const,
          name: video.name,
          originalName: video.name,
          localId: (video as any).localId,
        };
      },
      1,
    );

    const media = [...uploadedImages, ...uploadedVideos].map((item, index) => ({
      ...item,
      sortIndex: index,
    }));

    return request<AddTransactionMediaResponse>(
      `/transactions/${payload.transactionId}/media`,
      {
        method: "POST",
        body: { media },
      },
    );
  },

  listMedia: (transactionId: string) =>
    request<ListTransactionMediaResponse>(
      `/transactions/${transactionId}/media`,
      {
        method: "GET",
      },
    ),

  getById: (transactionId: string) =>
    request<{
      success: boolean;
      data: TransactionItem & {
        media?: TransactionMediaItem[];
      };
    }>(`/transactions/${transactionId}`, {
      method: "GET",
    }),

  deleteMedia: (mediaId: string) =>
    request<DeleteTransactionMediaResponse>(`/transactions/media/${mediaId}`, {
      method: "DELETE",
    }),

  // old global list, keep only for admin/debug
  list: () =>
    request<{
      success: boolean;
      data: TransactionItem[];
    }>("/transactions", {
      method: "GET",
    }),
};