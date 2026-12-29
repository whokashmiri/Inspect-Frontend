//FolderAndAssetScreen.tsx
import CreateAssetWizardModal from "./CreateAssetWizardModal";
import AssetGalleryScreen, { PickedAssetCategory } from "./AssetGalleryScreen";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "expo-router";
import { useFonts } from "expo-font";
import fonts from "../fonts/fonts";
import {
  useSafeAreaInsets,
  SafeAreaView,
} from "react-native-safe-area-context";
import { AssetDraft } from "./utils/types";
import { mapAssetToDraft } from "./utils/assetMapper";
import CodeScannerModal from "../components/CodeScannerModal";
import { normalizeCode } from "../components/utils/codeScannerUtils";
import { useTranslation } from "react-i18next"; // ← i18n
import { useAuth } from "../../api/AuthContext";
import ImageViewer from "react-native-image-zoom-viewer";
import { VideoView, useVideoPlayer } from "expo-video";
import {
  finalizeRecentAsset,
  discardPendingRecentAsset,
} from "../offline/assetRecentStorage";

import {
  useWindowDimensions,
  Alert,
  FlatList,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  TouchableWithoutFeedback,
  Keyboard,
  Dimensions,
  Image,
} from "react-native";
import { projectContentApi, AssetItem, FolderItem } from "../../api/api";

import {
  safeApiCall,
  getPendingCount,
  syncQueue,
  useIsOnline,
  isProjectDownloaded,
  getOfflineContents,
  upsertOfflineFolder,
  upsertOfflineAsset,
  getOfflineAssetById,
  getOfflineRawDataKeys,
  advancedSearchOfflineAssets,
  getOfflineConditions,
  deleteOfflineAssetsByIds,
  deletePendingCreateAssetByLocalId,
} from "../offline";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";

import { useConnectivity } from "../components/connectivity/ConnectivityContext";
import type { OfflineResult } from "../offline/types";

type RouteParams = {
  projectId: string;
  projectName: string;
  offlineMode?: boolean;
};
type AssetSaveContext = {
  recentKey?: string;
};

type FolderPathItem = {
  id: string | null;
  name: string;
};

type Props = {
  route: {
    params: RouteParams;
  };
};

type CreateAssetOnlineResult = {
  asset: AssetItem;
  message?: string;
};

const isOfflineResult = (
  result: CreateAssetOnlineResult | OfflineResult,
): result is OfflineResult => {
  return "offline" in result && result.offline === true;
};

const NUM_COLUMNS = 2;
const FLAT_COLUMNS = 1;
const SCREEN_WIDTH = Dimensions.get("window").width;
const HORIZONTAL_PADDING = 10;
const GRID_GAP = 5;
const ITEM_SIZE =
  (SCREEN_WIDTH - HORIZONTAL_PADDING * 2 - GRID_GAP * (NUM_COLUMNS - 1)) /
  NUM_COLUMNS;

function MediaVideoPlayer({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (player) => {
    player.loop = false;
    player.play();
  });

  return (
    <VideoView player={player} style={styles.videoPlayer} nativeControls />
  );
}
export default function FolderAndAssetScreen({ route }: Props) {
  const { t } = useTranslation();

  const { user } = useAuth();
  const [rawDataKeys, setRawDataKeys] = useState<string[]>([]);
  const [selectedRawDataFilters, setSelectedRawDataFilters] = useState<
    { key: string; value: string }[]
  >([]);

  const [assetCategoryModalVisible, setAssetCategoryModalVisible] =
    useState(false);
  const [createAssetInitialData, setCreateAssetInitialData] = useState<
    Partial<AssetDraft> | undefined
  >(undefined);
  const [createAssetRecentKey, setCreateAssetRecentKey] = useState<
    string | null
  >(null);
  const [assetGalleryVisible, setAssetGalleryVisible] = useState(false);
  const [assetGalleryMode, setAssetGalleryMode] = useState<"create" | "edit">(
    "create",
  );

  const { width, height } = useWindowDimensions();
  const isSmallScreen = width < 380 || height < 700;
  const isTablet = width >= 768;

  const folderModalWidth = Math.min(width * 0.92, isTablet ? 460 : 400);
  const folderModalMaxHeight = height * 0.45;
  const [assetMenuVisible, setAssetMenuVisible] = useState(false);
  const [selectedAssetForMenu, setSelectedAssetForMenu] =
    useState<AssetItem | null>(null);
  const [deletingAssetId, setDeletingAssetId] = useState<string | null>(null);
  const [showFullProjectName, setShowFullProjectName] = useState(false);
  const [advancedSearchResults, setAdvancedSearchResults] = useState<
    AssetItem[]
  >([]);
  const [advancedSearchLoading, setAdvancedSearchLoading] = useState(false);
  const [advancedSearchPage, setAdvancedSearchPage] = useState(1);
  const [advancedSearchHasMore, setAdvancedSearchHasMore] = useState(true);
  const [rawKeyModalVisible, setRawKeyModalVisible] = useState(false);
  const [activeRawDataKey, setActiveRawDataKey] = useState<string | null>(null);
  const [rawDataKeyValues, setRawDataKeyValues] = useState<string[]>([]);
  const [unsyncedAssetIds, setUnsyncedAssetIds] = useState<string[]>([]);
  const [uploadingAssetIds, setUploadingAssetIds] = useState<string[]>([]);
  const [mediaViewerVisible, setMediaViewerVisible] = useState(false);
  const [viewerMedia, setViewerMedia] = useState<any[]>([]);
  const [activeMediaIndex, setActiveMediaIndex] = useState(0);
  const [projectAssetLocations, setProjectAssetLocations] = useState<
    {
      value: string;
      source: "normalizedData" | "newAssetLocation";
    }[]
  >([]);
  const [projectConditions, setProjectConditions] = useState<string[]>([]);
  const [workModeSnackbarVisible, setWorkModeSnackbarVisible] = useState(false);
  const workModeResolverRef = useRef<((proceed: boolean) => void) | null>(null);

  const closeMediaViewer = () => {
    setMediaViewerVisible(false);

    setTimeout(() => {
      setViewerMedia([]);
      setActiveMediaIndex(0);
    }, 100);
  };

  const getNestedRawDataValue = (rawData: any, key?: string | null) => {
    if (!rawData || !key) return rawData;
    return key.split(".").reduce((acc, part) => {
      if (acc === null || acc === undefined) return undefined;
      return acc[part];
    }, rawData);
  };

  const rawDataValueMatches = (value: any, search: string): boolean => {
    if (value === null || value === undefined) return false;
    const needle = search.trim().toLowerCase();
    if (!needle) return true;
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      return String(value).toLowerCase().includes(needle);
    }
    if (Array.isArray(value)) {
      return value.some((item) => rawDataValueMatches(item, search));
    }
    if (typeof value === "object") {
      return Object.values(value).some((item) =>
        rawDataValueMatches(item, search),
      );
    }
    return false;
  };

  const isVideoMedia = (item: any) => {
    const url = item?.url || item?.uri || "";
    return (
      item?.mediaType === "video" ||
      item?.mimeType?.startsWith?.("video/") ||
      item?.type?.startsWith?.("video/") ||
      url.includes("/video/upload/") ||
      url.toLowerCase().endsWith(".mp4") ||
      url.toLowerCase().endsWith(".mov")
    );
  };

  type StructuredAssetImages = {
    main: any | null;
    plate: any | null;
    details: any | null;
    odometer: any | null;
    brand: any | null;
    other: any[];
    quick: any[];
  };

  const createEmptyAssetImages = (): StructuredAssetImages => ({
    main: null,
    plate: null,
    details: null,
    odometer: null,
    brand: null,
    other: [],
    quick: [],
  });

  const flattenAssetImages = (images: any): any[] => {
    if (!images) return [];

    if (Array.isArray(images)) {
      return images.filter(Boolean);
    }

    if (typeof images !== "object") return [];

    return [
      images.main,
      images.plate,
      images.details,
      images.odometer,
      images.brand,
      ...(Array.isArray(images.other) ? images.other : []),
      ...(Array.isArray(images.quick) ? images.quick : []),
    ].filter(Boolean);
  };

  const getAssetImagesOnly = (asset: AssetItem) => {
    return flattenAssetImages((asset as any).images).filter(
      (item: any) => !isVideoMedia(item),
    );
  };

  const extractRawDataKeys = (
    obj: any,
    prefix = "",
    keys = new Set<string>(),
  ) => {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return keys;
    Object.keys(obj).forEach((key) => {
      const fullKey = prefix ? `${prefix}.${key}` : key;
      keys.add(fullKey);
      const value = obj[key];
      if (value && typeof value === "object" && !Array.isArray(value)) {
        extractRawDataKeys(value, fullKey, keys);
      }
    });
    return keys;
  };

  const getRawDataValue = (rawData: any, key: string) => {
    const cleanedRawData = cleanAssetRawData(rawData);

    if (!cleanedRawData || !key) return null;

    return key.split(".").reduce((acc, k) => {
      if (acc === null || acc === undefined) return null;
      return acc[k];
    }, cleanedRawData);
  };

  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const SEARCH_PAGE_SIZE = 15;

  const handleBackPress = async () => {
    if (navigatingFolderId) return;

    const isSearching =
      searchQuery.trim().length > 0 || selectedRawDataFilters.length > 0;

    if (isSearching) {
      setSearchQuery("");
      setDebouncedSearchQuery("");
      setSelectedRawDataFilters([]);
      setAdvancedSearchResults([]);
      setAdvancedSearchPage(1);
      setAdvancedSearchHasMore(true);
      setActiveRawDataKey(null);
      setRawDataKeyValues([]);
      setRawKeyModalVisible(false);
      return;
    }

    if (
      adminRootFolderIdRef.current &&
      currentFolderId === adminRootFolderIdRef.current
    ) {
      router.back();
      return;
    }

    if (path.length > 2) {
      const previousIndex = path.length - 2;
      await goToPathIndex(previousIndex);
      return;
    }

    router.back();
  };

  const folderInputRef = useRef<TextInput>(null);
  const isOnline = useIsOnline();
  const {
    manualOffline,
    setManualOffline,
    syncNow: connectivitySyncNow,
    isSyncing: connectivityIsSyncing,
    getProjectWorkMode,
    setProjectWorkMode,
  } = useConnectivity();

  const autoEnterRootAttemptedRef = useRef(false);
  const adminRootFolderIdRef = useRef<string | null>(null);
  const downloadCheckCompletedRef = useRef(false);

  const assetWizardInputRef = useRef<TextInput>(null);
  // const autoSyncLockRef = useRef(false);

  const quantitySaveTimersRef = useRef<
    Record<string, ReturnType<typeof setTimeout>>
  >({});
  const quantitySavingRef = useRef<Record<string, boolean>>({});

  const openFolderModal = () => {
    setFolderModalVisible(true);
    setFolderName("");
    requestAnimationFrame(() => {
      setTimeout(() => {
        folderInputRef.current?.focus();
      }, 350);
    });
  };

  const router = useRouter();

  const [loaded] = useFonts({
    ...fonts.poppins,
    ...fonts.inter,
  });
  const insets = useSafeAreaInsets();

  const { projectId, projectName, offlineMode } = route.params;
  const [isSyncing, setIsSyncing] = useState(false);

  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [path, setPath] = useState<FolderPathItem[]>([
    { id: null, name: projectName },
  ]);
  const isRootFolder = currentFolderId === null;

  const [loading, setLoading] = useState(true);
  const [contentLoading, setContentLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [pendingAssetSaveCount, setPendingAssetSaveCount] = useState(0);
  const [pendingScannedCode, setPendingScannedCode] = useState<string | null>(
    null,
  );
  const [downloadedOffline, setDownloadedOffline] = useState(false);
  const [downloadCheckCompleted, setDownloadCheckCompleted] = useState(false);
  const [snackbar, setSnackbar] = useState<{
    message: string;
    type: "success" | "error" | "info";
  } | null>(null);
  const snackbarTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [folderModalVisible, setFolderModalVisible] = useState(false);
  const [assetModalVisible, setAssetModalVisible] = useState(false);
  const [editingAsset, setEditingAsset] = useState<AssetItem | null>(null);

  const [assetFlowLoading, setAssetFlowLoading] = useState(false);
  const [assetFlowLoadingText, setAssetFlowLoadingText] = useState("");

  const [autoOpenCameraForEdit, setAutoOpenCameraForEdit] = useState(false);

  const [codeScannerVisible, setCodeScannerVisible] = useState(false);
  const [codeLookupLoading, setCodeLookupLoading] = useState(false);

  const [folderName, setFolderName] = useState("");
  const [navigatingFolderId, setNavigatingFolderId] = useState<string | null>(
    null,
  );
  const [filter, setFilter] = useState<
    "all" | "done" | "incomplete" | "not_present"
  >("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchByValTechId, setSearchByValTechId] = useState(false);

  useEffect(() => {
    const loadRawDataKeys = async () => {
      if (projectId.startsWith("offline_")) return;
      try {
        const shouldUseOfflineCache =
          downloadedOffline && (isOnline === false || isOnline === null);
        if (shouldUseOfflineCache) {
          const keys = await getOfflineRawDataKeys(projectId);
          if (shouldUseOfflineCache) {
            setRawDataKeys(
              keys.filter((key: string) => !RAW_DATA_SYSTEM_KEYS.has(key)),
            );
            return;
          }
          const scanFolder = async (parentId: string | null) => {
            const data = await getOfflineContents(projectId, parentId);
            for (const asset of data.assets || []) {
              extractRawDataKeys((asset as any).rawData);
            }
            for (const folder of data.folders || []) {
              await scanFolder(folder.id);
            }
          };
          await scanFolder(null);
          setRawDataKeys(
            Array.from(keys)
              .filter((key) => !RAW_DATA_SYSTEM_KEYS.has(key))
              .sort(),
          );
          return;
        }
        const result =
          await projectContentApi.advancedGetRawDataKeys(projectId);
        setRawDataKeys(
          (result.keys || []).filter(
            (key: string) => !RAW_DATA_SYSTEM_KEYS.has(key),
          ),
        );
      } catch (error) {
        console.warn("RAW DATA KEYS ERROR:", error);
      }
    };
    loadRawDataKeys();
  }, [projectId, downloadedOffline, isOnline]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery.trim());
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const checkDownloaded = async () => {
      setDownloadCheckCompleted(false);

      if (projectId.startsWith("offline_")) {
        setDownloadedOffline(false);
        downloadCheckCompletedRef.current = true;
        setDownloadCheckCompleted(true);
        return;
      }

      const downloaded = await isProjectDownloaded(projectId);

      setDownloadedOffline(downloaded);
      downloadCheckCompletedRef.current = true;
      setDownloadCheckCompleted(true);
    };

    autoEnterRootAttemptedRef.current = false;
    downloadCheckCompletedRef.current = false;

    checkDownloaded();
  }, [projectId]);
  useEffect(() => {
    return () => {
      if (snackbarTimeout.current) {
        clearTimeout(snackbarTimeout.current);
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      Object.values(quantitySaveTimersRef.current).forEach(clearTimeout);
    };
  }, []);

  const closeWorkModeSnackbar = (proceed: boolean) => {
    setWorkModeSnackbarVisible(false);

    const resolver = workModeResolverRef.current;

    workModeResolverRef.current = null;

    resolver?.(proceed);
  };

  const selectProjectWorkMode = async (mode: "online" | "offline") => {
    try {
      await setProjectWorkMode(projectId, mode);

      showSnackbar(
        mode === "offline"
          ? "Offline mode selected for this project."
          : "Online mode selected for this project.",
        "info",
      );

      closeWorkModeSnackbar(true);
    } catch (error: any) {
      showSnackbar(
        error?.message || "Could not save the project work mode.",
        "error",
      );

      closeWorkModeSnackbar(false);
    }
  };

  const showSnackbar = (
    message: string,
    type: "success" | "error" | "info" = "success",
  ) => {
    if (snackbarTimeout.current) {
      clearTimeout(snackbarTimeout.current);
    }
    setSnackbar({ message, type });
    snackbarTimeout.current = setTimeout(() => setSnackbar(null), 3000);
  };

  const refreshPendingCount = useCallback(async () => {
    const count = await getPendingCount();
    setPendingCount(count);
  }, []);

  const DEFAULT_CONDITIONS = [
    "New",
    "Excellent",
    "Good",
    "Very Good",
    "Acceptable",
    "Poor",
    "Scrape",
  ];

  const mergeConditionOptions = (items: string[] = []) => {
    const unique = new Map<string, string>();

    DEFAULT_CONDITIONS.forEach((item) => {
      unique.set(item.toLowerCase(), item);
    });

    items.forEach((item) => {
      const value = String(item || "").trim();

      if (value) {
        unique.set(value.toLowerCase(), value);
      }
    });

    return Array.from(unique.values()).sort((a, b) =>
      a.localeCompare(b, undefined, {
        sensitivity: "base",
        numeric: true,
      }),
    );
  };

  const loadProjectAssetLocations = useCallback(async () => {
    if (projectId.startsWith("offline_")) {
      setProjectAssetLocations([]);
      return;
    }

    try {
      const shouldUseOfflineCache =
        downloadedOffline && (isOnline === false || isOnline === null);

      if (shouldUseOfflineCache) {
        const locations = new Map<
          string,
          {
            value: string;
            source: "normalizedData" | "newAssetLocation";
          }
        >();

        const addLocation = (
          value: unknown,
          source: "normalizedData" | "newAssetLocation",
        ) => {
          const text = typeof value === "string" ? value.trim() : "";

          if (!text) return;

          const key = text.toLocaleLowerCase();

          if (!locations.has(key)) {
            locations.set(key, {
              value: text,
              source,
            });
          }
        };

        const scanFolder = async (parentId: string | null) => {
          const data = await getOfflineContents(projectId, parentId);

          for (const asset of data.assets || []) {
            addLocation(
              (asset as any).normalizedData?.asset_location,
              "normalizedData",
            );

            addLocation((asset as any).newAssetLocation, "newAssetLocation");
          }

          for (const folder of data.folders || []) {
            await scanFolder(folder.id);
          }
        };

        await scanFolder(null);

        setProjectAssetLocations(
          Array.from(locations.values()).sort((a, b) =>
            a.value.localeCompare(b.value),
          ),
        );

        return;
      }

      const result =
        await projectContentApi.getProjectAssetLocations(projectId);

      setProjectAssetLocations(result.locations || []);
    } catch (error) {
      console.warn("ASSET LOCATIONS ERROR:", error);

      setProjectAssetLocations([]);
    }
  }, [projectId, downloadedOffline, isOnline]);

  const loadProjectConditions = useCallback(async () => {
    if (projectId.startsWith("offline_")) {
      setProjectConditions(mergeConditionOptions([]));
      return;
    }

    try {
      const shouldUseOfflineCache =
        downloadedOffline && (isOnline === false || isOnline === null);

      const values = shouldUseOfflineCache
        ? await getOfflineConditions(projectId)
        : (await projectContentApi.getProjectConditions(projectId))
            .conditions || [];

      setProjectConditions(mergeConditionOptions(values));
    } catch (error) {
      console.warn("CONDITIONS ERROR:", error);
      setProjectConditions(mergeConditionOptions([]));
    }
  }, [projectId, downloadedOffline, isOnline]);

  useEffect(() => {
    loadProjectAssetLocations();
    loadProjectConditions();
  }, [loadProjectAssetLocations, loadProjectConditions]);

  const collectRawDataValuesForKey = useCallback(
    async (key: string) => {
      const values = new Set<string>();

      const shouldUseOfflineCache =
        downloadedOffline && (isOnline === false || isOnline === null);

      if (shouldUseOfflineCache) {
        const scanFolder = async (parentId: string | null) => {
          const data = await getOfflineContents(projectId, parentId);

          for (const asset of data.assets || []) {
            const value = getNestedRawDataValue(
              cleanAssetRawData((asset as any).rawData),
              key,
            );

            if (
              value !== null &&
              value !== undefined &&
              typeof value !== "object"
            ) {
              values.add(String(value));
            }
          }

          for (const folder of data.folders || []) {
            await scanFolder(folder.id);
          }
        };

        await scanFolder(null);
        setRawDataKeyValues(Array.from(values).sort());
        return;
      }

      const result = await projectContentApi.advancedGetRawDataKeyValues(
        projectId,
        key,
      );

      setRawDataKeyValues(result.values || []);
    },
    [projectId, downloadedOffline, isOnline],
  );

  const runAdvancedSearch = useCallback(
    async (page = 1, append = false) => {
      const query = debouncedSearchQuery.trim();
      if (!query && selectedRawDataFilters.length === 0) {
        setAdvancedSearchResults([]);
        setAdvancedSearchPage(1);
        setAdvancedSearchHasMore(true);
        return;
      }
      try {
        setAdvancedSearchLoading(true);
        const shouldUseOfflineCache =
          downloadedOffline && (isOnline === false || isOnline === null);
        if (shouldUseOfflineCache) {
          const allAssets: AssetItem[] = [];
          const collectAssets = async (parentId: string | null) => {
            const data = await getOfflineContents(projectId, parentId);
            allAssets.push(...((data.assets || []) as AssetItem[]));
            for (const folder of data.folders || []) {
              await collectAssets(folder.id);
            }
          };
          await collectAssets(null);
          let matchedAssets = allAssets.filter((asset: any) => {
            const matchesSelectedFilters =
              selectedRawDataFilters.length === 0 ||
              selectedRawDataFilters.every(({ key, value }) => {
                const rawValue = getNestedRawDataValue(
                  cleanAssetRawData(asset.rawData),
                  key,
                );

                if (rawValue === null || rawValue === undefined) return false;

                return (
                  String(rawValue).trim().toLowerCase() ===
                  String(value).trim().toLowerCase()
                );
              });

            const matchesSearch =
              !query ||
              (searchByValTechId
                ? rawDataValueMatches(asset.val_tech_id, query)
                : rawDataValueMatches(asset.code, query) ||
                  rawDataValueMatches(asset.name, query) ||
                  rawDataValueMatches(cleanAssetRawData(asset.rawData), query));

            return matchesSelectedFilters && matchesSearch;
          });
          if (filter === "done")
            matchedAssets = matchedAssets.filter((a) => a.isDone);
          if (filter === "incomplete")
            matchedAssets = matchedAssets.filter((a) => !a.isDone);

          if (filter === "not_present") {
            matchedAssets = matchedAssets.filter((a) => a.isPresent === false);
          }
          const start = (page - 1) * SEARCH_PAGE_SIZE;
          const nextAssets = matchedAssets.slice(
            start,
            start + SEARCH_PAGE_SIZE,
          );
          setAdvancedSearchResults((prev) =>
            append ? [...prev, ...nextAssets] : nextAssets,
          );
          setAdvancedSearchPage(page);
          setAdvancedSearchHasMore(
            start + SEARCH_PAGE_SIZE < matchedAssets.length,
          );
          return;
        }
        const result = await projectContentApi.advancedSearchContents(
          projectId,
          selectedRawDataFilters,
          query,
          filter,
          page,
          SEARCH_PAGE_SIZE,
          searchByValTechId ? "val_tech_id" : undefined,
        );
        const nextAssets = result.assets || [];
        setAdvancedSearchResults((prev) =>
          append ? [...prev, ...nextAssets] : nextAssets,
        );
        setAdvancedSearchPage(page);
        setAdvancedSearchHasMore(
          typeof (result as any).hasMore === "boolean"
            ? (result as any).hasMore
            : nextAssets.length === SEARCH_PAGE_SIZE,
        );
      } catch (error: any) {
        showSnackbar(
          error?.message || t("folderAssetScreen.searchError.defaultMessage"),
          "error",
        );
      } finally {
        setAdvancedSearchLoading(false);
      }
    },
    [
      projectId,
      selectedRawDataFilters,
      debouncedSearchQuery,
      searchByValTechId,
      filter,
      downloadedOffline,
      isOnline,
      t,
    ],
  );

  useEffect(() => {
    runAdvancedSearch(1, false);
  }, [runAdvancedSearch]);

  const loadMoreAdvancedResults = () => {
    if (
      advancedSearchLoading ||
      !advancedSearchHasMore ||
      !debouncedSearchQuery.trim()
    )
      return;
    runAdvancedSearch(advancedSearchPage + 1, true);
  };

  const getAssetLocationText = (asset: AssetItem) => {
    if (!asset.parent) return projectName;
    return `${projectName} / Folder`;
  };

  const isAdvancedSearching =
    debouncedSearchQuery.trim().length > 0 || selectedRawDataFilters.length > 0;

  const advancedSearchListItems = useMemo(() => {
    return advancedSearchResults.map((asset) => ({
      ...asset,
      itemType: "advancedAsset" as const,
    }));
  }, [advancedSearchResults]);

  const handleDetectedAssetCode = async (rawCode: string) => {
    const code = normalizeCode(rawCode);

    if (!code) return;

    try {
      setCodeLookupLoading(true);

      const shouldUseOffline =
        offlineMode ||
        (downloadedOffline && (isOnline === false || isOnline === null));

      let result;

      if (shouldUseOffline) {
        result = await advancedSearchOfflineAssets({
          projectId,
          search: code,
        });
      } else {
        result = await projectContentApi.advancedSearchContents(
          projectId,
          null,
          code,
        );
      }

      setCodeScannerVisible(false);

      const resultAssets = (result.assets || []) as AssetItem[];

      // First preference:
      // exact match against the dedicated code field.
      const exactCodeAsset =
        resultAssets.find(
          (asset) => normalizeCode(asset.code || "") === code,
        ) || null;

      // Fallback:
      // advanced search may have found the scanned value
      // inside name/rawData.
      const foundAsset = exactCodeAsset || resultAssets[0] || null;

      // -------------------------------------------------
      // ASSET FOUND
      // -------------------------------------------------
      if (foundAsset) {
        const scannedAsset: AssetItem = {
          ...foundAsset,
          isPresent: true,
        };

        openEditAsset(scannedAsset);
        return;
      }

      // -------------------------------------------------
      // ASSET NOT FOUND
      // -------------------------------------------------
      Alert.alert(
        "Asset not found",
        `No asset exists with barcode ${code}. Would you like to create a new asset?`,
        [
          {
            text: "Cancel",
            style: "cancel",
          },
          {
            text: "Create Asset",
            onPress: () => {
              setPendingScannedCode(code);

              setEditingAsset(null);
              setAutoOpenCameraForEdit(false);

              setAssetCategoryModalVisible(true);
            },
          },
        ],
      );
    } catch (error: any) {
      setCodeScannerVisible(false);

      showSnackbar(
        error?.message || "Could not search for this barcode.",
        "error",
      );
    } finally {
      setCodeLookupLoading(false);
    }
  };

  const fetchContentsData = useCallback(
    async (parent: string | null, ignoreFilters = false) => {
      if (projectId.startsWith("offline_")) {
        return { folders: [], assets: [] };
      }
      const shouldUseOffline =
        offlineMode ||
        (downloadedOffline && (isOnline === false || isOnline === null)) ||
        (downloadedOffline && pendingCount > 0);

      if (shouldUseOffline) {
        return getOfflineContents(projectId, parent);
      }

      return projectContentApi.listContents(
        projectId,
        parent,
        ignoreFilters ? "all" : filter,
        ignoreFilters ? "" : searchQuery,
      );
    },
    [
      projectId,
      offlineMode,
      downloadedOffline,
      isOnline,
      pendingCount,
      filter,
      searchQuery,
    ],
  );

  const autoEnterAdminRootFolder = useCallback(async () => {
    if (autoEnterRootAttemptedRef.current) return;

    autoEnterRootAttemptedRef.current = true;

    try {
      setLoading(true);
      setContentLoading(true);
      setFolders([]);
      setAssets([]);

      const rootData = await fetchContentsData(null, true);
      const rootFolders = (rootData.folders || []) as FolderItem[];

      if (!rootFolders.length) {
        setFolders([]);
        setAssets([]);

        showSnackbar(
          "Root folder does not exist. Contact your company admin.",
          "error",
        );

        return;
      }

      const rootFolder = rootFolders[0];

      adminRootFolderIdRef.current = rootFolder.id;

      setCurrentFolderId(rootFolder.id);
      setPath([
        { id: null, name: projectName },
        { id: rootFolder.id, name: rootFolder.name },
      ]);

      const insideRootData = await fetchContentsData(rootFolder.id);

      setFolders((insideRootData.folders || []) as FolderItem[]);
      setAssets((insideRootData.assets || []) as AssetItem[]);
    } catch (error: any) {
      showSnackbar(
        error?.message ||
          "Could not open root folder. Contact your company admin.",
        "error",
      );
    } finally {
      setLoading(false);
      setContentLoading(false);
      setRefreshing(false);
      setNavigatingFolderId(null);
    }
  }, [fetchContentsData, projectName]);

  const loadContents = useCallback(
    async (parent: string | null, options?: { showSkeleton?: boolean }) => {
      try {
        if (options?.showSkeleton) {
          setContentLoading(true);
          // setFolders([]);
          // setAssets([]);
        }

        if (projectId.startsWith("offline_")) {
          setFolders([]);
          setAssets([]);
          return;
        }

        const data = await fetchContentsData(parent);

        setFolders((data.folders || []) as FolderItem[]);
        setAssets((data.assets || []) as AssetItem[]);
      } catch (error: any) {
        try {
          const offlineData = await getOfflineContents(projectId, parent);
          setFolders((offlineData.folders || []) as FolderItem[]);
          setAssets((offlineData.assets || []) as AssetItem[]);
        } catch (offlineError) {
          console.error(error?.message || "Failed to load data");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
        setContentLoading(false);
        setNavigatingFolderId(null);
      }
    },
    [projectId, fetchContentsData],
  );

  useEffect(() => {
    if (!downloadCheckCompleted) {
      return;
    }

    if (!autoEnterRootAttemptedRef.current) {
      autoEnterAdminRootFolder();
      return;
    }
    if (searchQuery.trim() || selectedRawDataFilters.length > 0) {
      return;
    }

    loadContents(currentFolderId);
  }, [
    downloadCheckCompleted,
    autoEnterAdminRootFolder,
    loadContents,
    currentFolderId,
    filter,
    searchQuery,
    selectedRawDataFilters.length,
    downloadedOffline,
    isOnline,
  ]);

  const onRefresh = async () => {
    setRefreshing(true);

    try {
      if (isOnline === true) {
        await handleSyncNow(true);
      }

      await loadContents(currentFolderId);
      await refreshPendingCount();
    } finally {
      setRefreshing(false);
    }
  };

  const askWorkMode = useCallback(async (): Promise<boolean> => {
    const existingMode = getProjectWorkMode(projectId);

    if (existingMode) {
      return true;
    }

    if (workModeSnackbarVisible) {
      return false;
    }

    return new Promise<boolean>((resolve) => {
      workModeResolverRef.current = resolve;

      setWorkModeSnackbarVisible(true);
    });
  }, [projectId, getProjectWorkMode, workModeSnackbarVisible]);

  const handleSyncNow = useCallback(
    async (silent = false) => {
      if (isOnline !== true) {
        if (!silent) {
          showSnackbar(t("folderAssetScreen.sync.offlineMessage"), "info");
        }

        return;
      }

      if (isSyncing || connectivityIsSyncing) {
        return;
      }

      const latestPendingCount = await getPendingCount();

      setPendingCount(latestPendingCount);

      if (latestPendingCount <= 0) {
        if (!silent) {
          showSnackbar(t("folderAssetScreen.sync.allSyncedMessage"), "success");
        }

        return;
      }

      setIsSyncing(true);

      try {
        await connectivitySyncNow();
        await refreshPendingCount();

        setUnsyncedAssetIds([]);
      } catch (error: any) {
        if (!silent) {
          showSnackbar(error?.message || "Synchronization failed", "error");
        }
      } finally {
        setIsSyncing(false);
      }
    },
    [
      isOnline,
      isSyncing,
      connectivityIsSyncing,
      connectivitySyncNow,
      refreshPendingCount,
      t,
    ],
  );

  useEffect(() => {
    const refreshCount = async () => {
      const count = await getPendingCount();
      setPendingCount(count);
    };

    void refreshCount();

    const interval = setInterval(() => {
      void refreshCount();
    }, 5000);

    return () => {
      clearInterval(interval);
    };
  }, []);

  const prevPendingCountRef = useRef(pendingCount);

  useEffect(() => {
    const wasPending = prevPendingCountRef.current > 0;
    const isFullySynced = pendingCount === 0;

    if (wasPending && isFullySynced && isOnline) {
      loadContents(currentFolderId);
    }

    prevPendingCountRef.current = pendingCount;
  }, [pendingCount, isOnline, currentFolderId, loadContents]);

  const openFolder = async (folder: FolderItem) => {
    if (navigatingFolderId) return;
    setNavigatingFolderId(folder.id);
    setCurrentFolderId(folder.id);
    setPath((prev) => [...prev, { id: folder.id, name: folder.name }]);
    await loadContents(folder.id, { showSkeleton: true });
  };

  const goToPathIndex = async (index: number) => {
    if (navigatingFolderId) return;
    if (index === 0 && adminRootFolderIdRef.current) {
      return;
    }
    const nextPath = path.slice(0, index + 1);
    const selected = nextPath[nextPath.length - 1];
    const folderId = selected.id;
    setPath(nextPath);
    setCurrentFolderId(folderId);
    setNavigatingFolderId(folderId ?? "root");
    await loadContents(folderId, { showSkeleton: true });
  };

  const buildLocalFolder = (name: string): FolderItem => ({
    id: `offline_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
    name,
    parentId: currentFolderId ?? null,
    projectId,
    createdAt: new Date().toISOString(),
    createdBy: { id: "offline-user", fullName: "You", email: "" },
  });

  const handleCreateFolder = async () => {
    if (!folderName.trim()) {
      showSnackbar(
        t("folderAssetScreen.folderModal.validationMessage"),
        "error",
      );
      return;
    }

    const proceed = await askWorkMode();

    if (!proceed) {
      return;
    }

    const payload = {
      projectId,
      name: folderName.trim(),
      parentId: currentFolderId,
    };

    try {
      const result = await safeApiCall(
        () => projectContentApi.createFolder(payload),
        payload,
        {
          type: "createFolder",
          projectId,
        },
      );

      await refreshPendingCount();

      if ("offline" in result) {
        if (downloadedOffline) {
          const localFolder = buildLocalFolder(folderName.trim());

          localFolder.id = result.localId;

          await upsertOfflineFolder(localFolder);
        }

        showSnackbar(result.message, "info");
      } else {
        if (downloadedOffline) {
          await upsertOfflineFolder(result.folder);
        }

        showSnackbar(
          t("folderAssetScreen.folderModal.successMessage"),
          "success",
        );
      }

      setFolderName("");
      setFolderModalVisible(false);

      await loadContents(currentFolderId, {
        showSkeleton: true,
      });
    } catch (error: any) {
      showSnackbar(
        error?.message || t("folderAssetScreen.folderModal.errorMessage"),
        "error",
      );
    }
  };

  const normalizeAssetType = (
    value?: "vehicle" | "other" | "Vehicle" | "Other" | null,
  ): "vehicle" | "other" => {
    return String(value || "").toLowerCase() === "vehicle"
      ? "vehicle"
      : "other";
  };

  const RAW_DATA_SYSTEM_KEYS = new Set([
    "quantity",
    "subAssetType",
    "customAssetType",
    "asset_location",
  ]);

  const cleanAssetRawData = (rawData?: Record<string, any> | null) => {
    const source =
      rawData && typeof rawData === "object" && !Array.isArray(rawData)
        ? { ...rawData }
        : {};

    RAW_DATA_SYSTEM_KEYS.forEach((key) => {
      delete source[key];
    });

    return source;
  };

  const isRemoteMediaUrl = (value?: string | null) => {
    const text = String(value || "")
      .trim()
      .toLowerCase();

    return text.startsWith("http://") || text.startsWith("https://");
  };

  const normalizeLocalMediaItem = (item: any, index = 0) => {
    if (!item) return null;

    const uri = item.uri || item.url || "";
    const url = item.url || item.uri || "";

    if (!uri && !url) return null;

    const isExisting =
      item.existing === true ||
      !!item.publicId ||
      isRemoteMediaUrl(item.url) ||
      isRemoteMediaUrl(item.uri);

    return {
      ...item,
      uri,
      url,
      name: item.name || `media_${Date.now()}_${index}`,
      type: item.type || item.mimeType || "application/octet-stream",
      mimeType: item.mimeType ?? item.type ?? null,
      publicId: item.publicId ?? null,
      mediaType:
        item.mediaType ??
        (item.type?.startsWith?.("video/") ||
        item.mimeType?.startsWith?.("video/")
          ? "video"
          : "image"),
      thumbnailUrl: item.thumbnailUrl ?? null,
      duration: item.duration ?? null,
      existing: isExisting,
    };
  };

  const normalizeLocalMedia = (items: any[] = []) => {
    return (Array.isArray(items) ? items : [])
      .map((item, index) => normalizeLocalMediaItem(item, index))
      .filter(Boolean);
  };

  const normalizeAssetImages = (images: any): StructuredAssetImages => {
    const empty = createEmptyAssetImages();

    if (!images) return empty;

    if (Array.isArray(images)) {
      return {
        ...empty,
        other: normalizeLocalMedia(images),
      };
    }

    if (typeof images !== "object") return empty;

    return {
      main: normalizeLocalMediaItem(images.main, 4),
      plate: normalizeLocalMediaItem(images.plate, 0),
      details: normalizeLocalMediaItem(images.details, 1),
      odometer: normalizeLocalMediaItem(images.odometer, 2),
      brand: normalizeLocalMediaItem(images.brand, 3),
      other: normalizeLocalMedia(images.other),
      quick: normalizeLocalMedia(images.quick),
    };
  };

  const buildLocalAsset = (draft: AssetDraft): AssetItem => {
    const normalizedAssetType = normalizeAssetType(draft.assetType as any);
    const isVehicle = normalizedAssetType === "vehicle";

    const rawData = cleanAssetRawData((draft as any).rawData);

    const quantity = isVehicle
      ? 1
      : normalizeAssetQuantity((draft as any).quantity ?? 1);

    const notesText = String(draft.notes || "").trim();

    return {
      id: `offline_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,

      name: draft.name,

      val_tech_id: null,

      client_code: (draft as any).client_code?.trim() || null,

      employer: (draft as any).employer?.trim() || "undefined",
      categoryId: isVehicle ? null : ((draft as any).categoryId ?? null),
      category: isVehicle ? null : ((draft as any).category ?? null),

      typeId: isVehicle ? null : ((draft as any).typeId ?? null),
      type: isVehicle ? null : ((draft as any).type ?? null),

      nameId: isVehicle ? null : ((draft as any).nameId ?? null),

      parent: currentFolderId ?? null,

      quantity,
      normalizedData:
        !isVehicle &&
        draft.normalizedData &&
        typeof draft.normalizedData === "object"
          ? { ...draft.normalizedData }
          : {},

      newAssetLocation: isVehicle
        ? null
        : draft.newAssetLocation?.trim() || "Undefined",
      rawData,

      projectId,

      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),

      condition: normalizeConditionValue(draft.condition),

      assetType: normalizedAssetType,
      inspectionType:
        ((draft as any).inspectionType === "quick" ? "quick" : "detailed") as
          | "quick"
          | "detailed",

      brand: isVehicle ? draft.brand || null : null,
      model: isVehicle ? draft.model || null : null,
      code: draft.code || null,

      manufactureYear: isVehicle ? draft.manufactureYear || null : null,
      kilometersDriven: isVehicle ? draft.kilometersDriven || null : null,

      isDone: draft.isDone ?? false,

      hasNotes: notesText.length > 0,
      notes: notesText || null,

      isPresent: draft.isPresent ?? true,

      createdBy: {
        id: "offline-user",
        fullName: "You",
        email: "",
      },

      images: normalizeAssetImages(draft.images),

      voiceNotes: normalizeLocalMedia(draft.voiceNotes || []),
    };
  };

  const normalizeConditionValue = (value?: string | null) => {
    const text = String(value || "").trim();
    return text || "Good";
  };

  const normalizeAssetQuantity = (value: any) => {
    const numberValue = Number(value);

    if (!Number.isFinite(numberValue) || numberValue < 1) {
      return 1;
    }

    return Math.floor(numberValue);
  };

  const createAssetAsync = async (
    draft: AssetDraft,
    context?: AssetSaveContext,
  ) => {
    const clientMutationId =
      (draft as any).clientMutationId ||
      `asset_${projectId}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

    const optimisticAsset = buildLocalAsset(draft);
    optimisticAsset.id = clientMutationId;

    setUnsyncedAssetIds((prev) => [...prev, clientMutationId]);
    setUploadingAssetIds((prev) => [...prev, clientMutationId]);
    setAssets((prev) => [optimisticAsset, ...prev]);

    try {
      const allImages = normalizeAssetImages(draft.images);
      const allVoiceNotes = normalizeLocalMedia(draft.voiceNotes || []);

      const normalizedAssetType = normalizeAssetType(draft.assetType as any);
      const isVehicle = normalizedAssetType === "vehicle";

      const rawData = cleanAssetRawData((draft as any).rawData);

      const condition = normalizeConditionValue(draft.condition);

      const safeQuantity = isVehicle
        ? 1
        : normalizeAssetQuantity((draft as any).quantity ?? 1);

      const normalizedData =
        !isVehicle &&
        draft.normalizedData &&
        typeof draft.normalizedData === "object"
          ? { ...draft.normalizedData }
          : {};

      const newAssetLocation = isVehicle
        ? null
        : draft.newAssetLocation?.trim() || "Undefined";

      const finalRawData = rawData;

      const notesText = String(draft.notes || "").trim();
      console.log("CREATE ASSET DRAFT CODE:", draft.code);
      const payload = {
        clientMutationId,
        projectId,
        name: draft.name,
        client_code: (draft as any).client_code?.trim() || null,

        employer: (draft as any).employer?.trim() || "Undefined ",
        parent: currentFolderId || undefined,

        images: allImages,
        voiceNotes: allVoiceNotes,

        condition,
        code: draft.code || null,
        assetType: normalizedAssetType,
        inspectionType:
          ((draft as any).inspectionType === "quick" ? "quick" : "detailed") as
            | "quick"
            | "detailed",

        categoryId: isVehicle ? null : (draft.categoryId ?? null),

        category: isVehicle ? null : (draft.category ?? null),

        typeId: isVehicle ? null : (draft.typeId ?? null),

        type: isVehicle ? null : (draft.type ?? null),

        nameId: isVehicle ? null : (draft.nameId ?? null),

        normalizedData,
        newAssetLocation,
        quantity: safeQuantity,
        rawData: finalRawData,

        brand: isVehicle ? draft.brand || null : null,
        model: isVehicle ? draft.model || null : null,
        manufactureYear: isVehicle ? draft.manufactureYear || null : null,
        kilometersDriven: isVehicle ? draft.kilometersDriven || null : null,

        notes: notesText || null,

        isDone: draft.isDone ?? false,
        isPresent: draft.isPresent ?? true,
      };
      console.log("CREATE ASSET PAYLOAD CODE:", payload.code);

      const normalizedOptimisticAsset = {
        ...optimisticAsset,
        id: clientMutationId,
        projectId,
        parent: currentFolderId || null,
        folderId: currentFolderId || null,
        client_code: (draft as any).client_code?.trim() || null,

        employer: (draft as any).employer?.trim() || "Undefined",

        condition,
        assetType: normalizedAssetType,
        inspectionType:
          ((draft as any).inspectionType === "quick" ? "quick" : "detailed") as
            | "quick"
            | "detailed",
        categoryId: isVehicle ? null : (draft.categoryId ?? null),

        category: isVehicle ? null : (draft.category ?? null),

        typeId: isVehicle ? null : (draft.typeId ?? null),

        type: isVehicle ? null : (draft.type ?? null),

        nameId: isVehicle ? null : (draft.nameId ?? null),

        normalizedData,
        newAssetLocation,
        quantity: safeQuantity,
        rawData: finalRawData,

        brand: isVehicle ? draft.brand || null : null,
        model: isVehicle ? draft.model || null : null,
        manufactureYear: isVehicle ? draft.manufactureYear || null : null,
        kilometersDriven: isVehicle ? draft.kilometersDriven || null : null,

        hasNotes: notesText.length > 0,
        notes: notesText || null,
        code: draft.code || null,

        isDone: draft.isDone ?? false,
        isPresent: draft.isPresent ?? true,

        images: allImages,
        voiceNotes: allVoiceNotes,
        updatedAt: new Date().toISOString(),
      };

      const result = await safeApiCall<CreateAssetOnlineResult>(
        () => projectContentApi.createAsset(payload),
        payload,
        { type: "createAsset", projectId },
      );

      await refreshPendingCount();

      if ("offline" in result) {
        const localId = result.localId;

        const localAsset: AssetItem = {
          ...normalizedOptimisticAsset,
          id: localId,
        };

        setAssets((prev) =>
          prev.map((asset) =>
            asset.id === clientMutationId ? localAsset : asset,
          ),
        );

        setUnsyncedAssetIds((prev) => [
          ...prev.filter((id) => id !== clientMutationId),
          localId,
        ]);

        setUploadingAssetIds((prev) =>
          prev.filter((id) => id !== clientMutationId),
        );

        if (downloadedOffline) {
          await upsertOfflineAsset(localAsset);
        }

        /*
         * OFFLINE IS ALREADY A SUCCESSFUL SAVE
         * for the user's current workflow.
         *
         * Do not wait for server synchronization.
         */
        if (context?.recentKey) {
          await finalizeRecentAsset({
            projectId,

            recentKey: context.recentKey,

            images: normalizeAssetImages(localAsset.images),
          });
        }

        await loadProjectAssetLocations();
        await loadProjectConditions();

        showSnackbar(result.message, "info");

        return;
      }

      setAssets((prev) => [
        result.asset,
        ...prev.filter(
          (asset) =>
            asset.id !== clientMutationId && asset.id !== result.asset.id,
        ),
      ]);
      if (context?.recentKey) {
        await finalizeRecentAsset({
          projectId,

          recentKey: context.recentKey,

          images: normalizeAssetImages(result.asset.images),
        });
      }
      setUnsyncedAssetIds((prev) =>
        prev.filter((id) => id !== clientMutationId),
      );

      setUploadingAssetIds((prev) =>
        prev.filter((id) => id !== clientMutationId),
      );

      if (downloadedOffline) {
        await upsertOfflineAsset(result.asset);
      }
      await loadProjectAssetLocations();
      await loadProjectConditions();

      showSnackbar(t("folderAssetScreen.snackbar.assetCreated"), "success");
    } catch (error: any) {
      if (context?.recentKey) {
        discardPendingRecentAsset(projectId, context.recentKey);
      }

      showSnackbar(
        error?.message || t("folderAssetScreen.snackbar.saveFailed"),
        "error",
      );
    }
  };

  const saveAndCreateNextAsset = async (
    draft: AssetDraft,
    context?: AssetSaveContext,
  ) => {
    const proceed = await askWorkMode();

    if (!proceed) {
      return;
    }

    const category =
      normalizeAssetType(draft.assetType as any) === "vehicle"
        ? "Vehicle"
        : "Other";

    /*
     * Open the next blank asset immediately after
     * the user confirms the work mode.
     */
    setEditingAsset(null);
    setAutoOpenCameraForEdit(false);
    setCreateAssetRecentKey(null);

    setCreateAssetInitialData(buildNewAssetInitialData(category));

    requestAnimationFrame(() => {
      assetWizardInputRef.current?.focus?.();
    });

    setPendingAssetSaveCount((count) => count + 1);

    void createAssetAsync(draft, context)
      .catch((error: any) => {
        showSnackbar(
          error?.message || t("folderAssetScreen.snackbar.saveFailed"),
          "error",
        );
      })
      .finally(() => {
        setPendingAssetSaveCount((count) => Math.max(0, count - 1));
      });
  };

  const updateAssetAsync = async (
    draft: AssetDraft,
    assetToUpdate: AssetItem | null = editingAsset,
    context?: AssetSaveContext,
  ) => {
    if (!assetToUpdate) return;

    const targetAsset = assetToUpdate;

    setUploadingAssetIds((prev) =>
      prev.includes(targetAsset.id) ? prev : [...prev, targetAsset.id],
    );

    try {
      const allImages = normalizeAssetImages(draft.images);

      const allVoiceNotes = normalizeLocalMedia(draft.voiceNotes || []);

      const normalizedAssetType = normalizeAssetType(draft.assetType as any);

      const isVehicle = normalizedAssetType === "vehicle";

      const rawData = cleanAssetRawData((draft as any).rawData);

      const condition = normalizeConditionValue(draft.condition);

      const safeQuantity = isVehicle
        ? 1
        : normalizeAssetQuantity((draft as any).quantity ?? 1);

      const normalizedData =
        !isVehicle &&
        draft.normalizedData &&
        typeof draft.normalizedData === "object"
          ? {
              ...draft.normalizedData,
            }
          : {};

      const newAssetLocation = isVehicle
        ? null
        : draft.newAssetLocation?.trim() || "Undefined";

      const finalRawData = rawData;

      const notesText = String(draft.notes || "").trim();

      const payload = {
        assetId: targetAsset.id,

        projectId,

        name: draft.name,

        client_code: (draft as any).client_code?.trim() || null,

        employer: (draft as any).employer?.trim() || "Undefined",

        images: allImages,

        voiceNotes: allVoiceNotes,

        condition,

        code: draft.code || null,

        assetType: normalizedAssetType,
        inspectionType:
          ((draft as any).inspectionType === "quick" ? "quick" : "detailed") as
            | "quick"
            | "detailed",

        categoryId: isVehicle ? null : (draft.categoryId ?? null),

        category: isVehicle ? null : (draft.category ?? null),

        typeId: isVehicle ? null : (draft.typeId ?? null),

        type: isVehicle ? null : (draft.type ?? null),

        nameId: isVehicle ? null : (draft.nameId ?? null),

        normalizedData,

        newAssetLocation,

        quantity: safeQuantity,

        rawData: finalRawData,

        brand: isVehicle ? draft.brand || null : null,

        model: isVehicle ? draft.model || null : null,

        manufactureYear: isVehicle ? draft.manufactureYear || null : null,

        kilometersDriven: isVehicle ? draft.kilometersDriven || null : null,

        notes: notesText || null,

        isDone: draft.isDone ?? false,

        isPresent: draft.isPresent ?? true,
      };

      const result = await safeApiCall(
        () => projectContentApi.updateAsset(payload),

        payload,

        {
          type: "updateAsset",
          projectId,
        },
      );

      await refreshPendingCount();


      if ("offline" in result) {
        const existingOfflineAsset = downloadedOffline
          ? ((await getOfflineAssetById(targetAsset.id)) ?? targetAsset)
          : targetAsset;

        const updatedOfflineAsset: AssetItem = {
          ...existingOfflineAsset,

          name: draft.name,

          client_code:
            (draft as any).client_code?.trim() ||
            existingOfflineAsset.client_code ||
            null,

          employer:
            (draft as any).employer?.trim() ||
            existingOfflineAsset.employer ||
            "Undefined",

          val_tech_id: existingOfflineAsset.val_tech_id ?? null,

          quantity: safeQuantity,

          categoryId: isVehicle ? null : (draft.categoryId ?? null),

          category: isVehicle ? null : (draft.category ?? null),

          typeId: isVehicle ? null : (draft.typeId ?? null),

          type: isVehicle ? null : (draft.type ?? null),

          nameId: isVehicle ? null : (draft.nameId ?? null),

          normalizedData,

          newAssetLocation,

          rawData: finalRawData,

          hasNotes: notesText.length > 0,

          notes: notesText || null,

          condition,

          code: draft.code ?? existingOfflineAsset.code ?? null,

          assetType: normalizedAssetType,
          inspectionType:
            ((draft as any).inspectionType === "quick" ? "quick" : "detailed") as
              | "quick"
              | "detailed",

          brand: isVehicle ? draft.brand || null : null,

          model: isVehicle ? draft.model || null : null,

          manufactureYear: isVehicle ? draft.manufactureYear || null : null,

          kilometersDriven: isVehicle ? draft.kilometersDriven || null : null,

          isDone: draft.isDone ?? existingOfflineAsset.isDone,

          isPresent: draft.isPresent ?? existingOfflineAsset.isPresent,

          updatedAt: new Date().toISOString(),

          images: allImages,

          voiceNotes: allVoiceNotes,
        };


        setAssets((prev) => [
          updatedOfflineAsset,

          ...prev.filter((asset) => asset.id !== targetAsset.id),
        ]);


        if (downloadedOffline) {
          await upsertOfflineAsset(updatedOfflineAsset);
        }


        if (context?.recentKey) {
          await finalizeRecentAsset({
            projectId,

            recentKey: context.recentKey,

            images: normalizeAssetImages(updatedOfflineAsset.images),
          });
        }

        await loadProjectAssetLocations();
        await loadProjectConditions();

        showSnackbar(result.message, "info");


        return;
      }

      const updatedOnlineAsset: AssetItem = {
        ...result.asset,


        updatedAt: result.asset.updatedAt || new Date().toISOString(),
      };


      setAssets((prev) => [
        updatedOnlineAsset,

        ...prev.filter(
          (asset) =>
            asset.id !== targetAsset.id && asset.id !== updatedOnlineAsset.id,
        ),
      ]);


      if (downloadedOffline) {
        await upsertOfflineAsset(updatedOnlineAsset);
      }


      if (context?.recentKey) {
        await finalizeRecentAsset({
          projectId,

          recentKey: context.recentKey,

          images: normalizeAssetImages(updatedOnlineAsset.images),
        });
      }

      await loadProjectAssetLocations();
      await loadProjectConditions();

      showSnackbar(t("folderAssetScreen.snackbar.assetUpdated"), "success");


      await loadContents(currentFolderId, {
        showSkeleton: true,
      });
    } catch (error) {
      console.error("[updateAssetAsync] failed", error);

      throw error;
    } finally {
      setUploadingAssetIds((prev) =>
        prev.filter((id) => id !== targetAsset.id),
      );
    }
  };

  const submitAssetInBackground = async (
    draft: AssetDraft,
    isEdit: boolean,
    context?: AssetSaveContext,
  ) => {
    const proceed = await askWorkMode();

    if (!proceed) {
      return;
    }

    closeAssetModal();

    setPendingAssetSaveCount((count) => count + 1);

    try {
      if (isEdit) {
        await updateAssetAsync(draft, editingAsset, context);
      } else {
        await createAssetAsync(draft, context);
      }
    } catch (error: any) {
      showSnackbar(
        error?.message || t("folderAssetScreen.snackbar.saveFailed"),
        "error",
      );
    } finally {
      setPendingAssetSaveCount((count) => Math.max(0, count - 1));
    }
  };
  const openEditAsset = (asset: AssetItem) => {
    Keyboard.dismiss();
    setCreateAssetRecentKey(null);

    setAssetGalleryVisible(false);
    setAssetCategoryModalVisible(false);

    setEditingAsset(asset);

    setCreateAssetInitialData({
      ...mapAssetToDraft(asset),

      client_code:
        asset.client_code ??
        asset.normalizedData?.client_code ??
        asset.rawData?.client_code ??
        null,

      employer:
        asset.employer ??
        asset.normalizedData?.employer ??
        asset.rawData?.employer ??
        "Undefined",

      val_tech_id: asset.val_tech_id ?? null,
    } as any);

    setAutoOpenCameraForEdit(false);
    setAssetModalVisible(true);
  };

  const closeAssetModal = () => {
    setAssetModalVisible(false);
    setAssetGalleryVisible(false);

    setEditingAsset(null);
    setCreateAssetInitialData(undefined);
    setCreateAssetRecentKey(null);

    setAutoOpenCameraForEdit(false);
  };

  const assetStats = useMemo(() => {
    const total = assets.length;
    const done = assets.filter((asset) => asset.isDone).length;
    const incomplete = assets.filter((asset) => !asset.isDone).length;

    const not_present = assets.filter(
      (asset) => asset.isPresent === false,
    ).length;

    return {
      all: total,
      done,
      incomplete,
      not_present,
    };
  }, [assets]);

  const filteredAssets = useMemo(() => {
    let filtered = assets;

    if (filter === "done") {
      filtered = filtered.filter((a) => a.isDone);
    } else if (filter === "incomplete") {
      filtered = filtered.filter((a) => !a.isDone);
    } else if (filter === "not_present") {
      filtered = filtered.filter((a) => a.isPresent === false);
    }

    const query = searchQuery.trim().toLowerCase();

    if (!query) return filtered;

    return filtered.filter((asset) => {
      if (searchByValTechId) {
        return rawDataValueMatches(asset.val_tech_id, query);
      }

      const name = String(asset.name ?? "").toLowerCase();
      const code = String(asset.code ?? "").toLowerCase();

      return (
        name.includes(query) ||
        code.includes(query) ||
        rawDataValueMatches(asset.rawData, query)
      );
    });
  }, [assets, filter, searchQuery, searchByValTechId]);

  const saveAndEditNextAsset = async (
    draft: AssetDraft,
    context?: AssetSaveContext,
  ) => {
    if (!editingAsset) return;

    const currentAsset = editingAsset;
    const currentAssetId = currentAsset.id;

    setAssetFlowLoading(true);
    setAssetFlowLoadingText("Loading next asset...");

    try {
      const visibleAssets = filteredAssets.length > 0 ? filteredAssets : assets;

      const currentIndex = visibleAssets.findIndex(
        (asset) => asset.id === currentAssetId,
      );

      const nextAsset =
        currentIndex >= 0 && currentIndex < visibleAssets.length - 1
          ? visibleAssets[currentIndex + 1]
          : visibleAssets[0];

      if (!nextAsset || nextAsset.id === currentAssetId) {
        showSnackbar("Asset saved. No next asset found.", "success");

        setPendingAssetSaveCount((count) => count + 1);

        void updateAssetAsync(draft, currentAsset, context)
          .catch((error: any) => {
            showSnackbar(
              error?.message || t("folderAssetScreen.snackbar.saveFailed"),
              "error",
            );
          })
          .finally(() => {
            setPendingAssetSaveCount((count) => Math.max(0, count - 1));
          });

        closeAssetModal();
        return;
      }


      const nextDraft = mapAssetToDraft(nextAsset);

      setCreateAssetInitialData({
        ...nextDraft,

        code: nextAsset.code ?? nextDraft.code ?? undefined,

        client_code:
          nextAsset.client_code ??
          nextAsset.normalizedData?.client_code ??
          nextAsset.rawData?.client_code ??
          null,

        employer:
          nextAsset.employer ??
          nextAsset.normalizedData?.employer ??
          nextAsset.rawData?.employer ??
          "Undefined",

        val_tech_id: nextAsset.val_tech_id ?? null,
      } as Partial<AssetDraft>);

      setEditingAsset(nextAsset);
      setCreateAssetRecentKey(null);

      setAutoOpenCameraForEdit(false);


      setPendingAssetSaveCount((count) => count + 1);

      void updateAssetAsync(draft, currentAsset, context)
        .catch((error: any) => {
          showSnackbar(
            error?.message || t("folderAssetScreen.snackbar.saveFailed"),
            "error",
          );
        })
        .finally(() => {
          setPendingAssetSaveCount((count) => Math.max(0, count - 1));
        });
    } finally {
      setTimeout(() => {
        setAssetFlowLoading(false);
        setAssetFlowLoadingText("");
      }, 250);
    }
  };
  const items = useMemo(() => {
    const combined = [
      ...folders.map((folder) => ({ ...folder, itemType: "folder" as const })),
      ...filteredAssets.map((asset) => ({
        ...asset,
        itemType: "asset" as const,
      })),
    ];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return combined;
    return combined.filter((item) => item.name?.toLowerCase().includes(q));
  }, [folders, filteredAssets, searchQuery]);

  const getCloudinaryImageUrl = (url: string, width = 800) => {
    if (!url || !url.includes("/image/upload/")) return url;

    return url.replace(
      "/image/upload/",
      `/image/upload/f_auto,q_auto,w_${width},c_limit/`,
    );
  };

  const getThumbnailUrl = (url: string) => getCloudinaryImageUrl(url, 200);
  const getViewerUrl = (url: string) => getCloudinaryImageUrl(url, 600);

  const getAssetImageUri = (asset: AssetItem) => {
    const image = getAssetImagesOnly(asset).find((img: any) => {
      const uri = img?.url || img?.uri;
      return typeof uri === "string" && uri.trim().length > 0;
    });

    const uri = image?.url || image?.uri || null;
    return uri ? getThumbnailUrl(uri) : null;
  };

  const getValidAssetMedia = (asset: AssetItem) => {
    return flattenAssetImages((asset as any).images).filter((media: any) => {
      const uri = media?.url || media?.uri;
      return typeof uri === "string" && uri.trim().length > 0;
    });
  };

  const renderSkeletons = () => {
    return Array.from({ length: 12 }).map((_, index) => (
      <View key={index} style={styles.gridItem}>
        <View style={styles.gridCard}>
          <View style={styles.skeletonIconGrid} />
          <View style={styles.skeletonTitleGrid} />
        </View>
      </View>
    ));
  };

  if (!loaded) return null;

  const openAssetMenu = (asset: AssetItem) => {
    setSelectedAssetForMenu(asset);
    setAssetMenuVisible(true);
  };

  const closeAssetMenu = () => {
    setSelectedAssetForMenu(null);
    setAssetMenuVisible(false);
  };

  const openAssetMediaViewer = (asset: AssetItem) => {
    const media = getValidAssetMedia(asset).map((item: any) => {
      const uri = item.url || item.uri;
      const isVideo = isVideoMedia(item);

      return {
        uri: isVideo ? uri : getViewerUrl(uri),
        mediaType: isVideo ? "video" : "image",
      };
    });

    if (media.length === 0) {
      showSnackbar("No media found for this asset", "info");
      return;
    }

    closeAssetMenu();

    setTimeout(() => {
      setViewerMedia(media);
      setActiveMediaIndex(0);
      setMediaViewerVisible(true);
    }, 100);
  };

  const canEditAssetName = !editingAsset
    ? true
    : editingAsset.id?.startsWith("offline_")
      ? true
      : editingAsset.createdBy?.id === user?.id;

  const handleDeleteAsset = async (asset: AssetItem) => {
    closeAssetMenu();

    Alert.alert(
      "Delete asset",
      `Are you sure you want to delete "${asset.name}"?`,
      [
        {
          text: "Cancel",
          style: "cancel",
        },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            const deletedAsset = asset;

            try {
              setDeletingAssetId(asset.id);

              setAssets((prev) => prev.filter((item) => item.id !== asset.id));

              setAdvancedSearchResults((prev) =>
                prev.filter((item) => item.id !== asset.id),
              );

              await deleteOfflineAssetsByIds([asset.id]);

              const isLocallyCreatedAsset =
                asset.id.startsWith("offline_") ||
                asset.id.startsWith("asset_");

              if (isLocallyCreatedAsset) {
                await deletePendingCreateAssetByLocalId(asset.id);

                await refreshPendingCount();

                showSnackbar("Offline asset deleted successfully", "success");

                return;
              }

              const payload = {
                assetId: asset.id,
                projectId,
              };

              const result = await safeApiCall(
                () => projectContentApi.deleteAsset(asset.id),
                {
                  assetId: asset.id,
                  projectId,
                },
                {
                  type: "deleteAsset",
                  projectId,
                },
              );

              await refreshPendingCount();

              if ("offline" in result) {
                setUnsyncedAssetIds((prev) =>
                  prev.filter((id) => id !== asset.id),
                );

                showSnackbar(
                  "Asset deleted offline. It will sync when you switch online.",
                  "info",
                );

                return;
              }

              showSnackbar("Asset deleted successfully", "success");
            } catch (error: any) {
              setAssets((prev) => {
                const alreadyExists = prev.some(
                  (item) => item.id === deletedAsset.id,
                );

                if (alreadyExists) {
                  return prev;
                }

                return [deletedAsset, ...prev];
              });

              if (downloadedOffline) {
                await upsertOfflineAsset(deletedAsset);
              }

              showSnackbar(error?.message || "Could not delete asset", "error");
            } finally {
              setDeletingAssetId(null);
            }
          },
        },
      ],
    );
  };

  const isAssetUploading = (asset: AssetItem) => {
    return uploadingAssetIds.includes(asset.id);
  };

  const isAssetSynced = (asset: AssetItem) => {
    return (
      !asset.id?.startsWith("offline_") &&
      !asset.id?.startsWith("asset_") &&
      !unsyncedAssetIds.includes(asset.id)
    );
  };

  const getAssetQuantity = (asset: AssetItem) => {
    const value = (asset as any).quantity ?? 1;

    const quantity = Number(value);

    if (!Number.isFinite(quantity) || quantity < 1) {
      return 1;
    }

    return Math.floor(quantity);
  };

  const buildQuantityPayload = (asset: AssetItem, quantity: number) => {
    const safeQuantity = Math.max(1, Math.floor(quantity || 1));
    const rawData = cleanAssetRawData((asset as any).rawData);

    return {
      assetId: asset.id,
      projectId,
      quantity: safeQuantity,

      rawData,
    };
  };

  const generateAssetName = (category: "Vehicle" | "Other") => {
    const prefix = category === "Vehicle" ? "Vehicle" : "Asset";
    const number = Math.floor(Math.random() * 999) + 1;

    return `${prefix} ${String(number).padStart(3, "0")}`;
  };

  const buildAssetCategoryInitialData = (
    selection: PickedAssetCategory,
  ): Partial<AssetDraft> => {
    return {
      assetType: "other",

      name: selection.name,
      // code: pendingScannedCode ?? undefined,

      categoryId: selection.categoryId,
      category: selection.category,

      typeId: selection.typeId,
      type: selection.type,

      nameId: selection.nameId,

      rawData: {},
    } as Partial<AssetDraft>;
  };

  const buildNewAssetInitialData = (
    category: "Vehicle" | "Other",
  ): Partial<AssetDraft> => {
    const normalizedAssetType = category === "Vehicle" ? "vehicle" : "other";

    return {
      name: generateAssetName(category),
      assetType: normalizedAssetType,
      condition: "Good",
      isPresent: true,
      isDone: true,
      quantity: 1,
      normalizedData: {},
      newAssetLocation: "Undefined",
      categoryId: null,
      category: null,

      typeId: null,
      type: null,

      nameId: null,
      rawData: {},
      images: createEmptyAssetImages(),
      voiceNotes: [],
      notes: "",
      hasNotes: false,
    };
  };

  const saveQuantityDebounced = (asset: AssetItem, nextQuantity: number) => {
    const assetId = asset.id;

    if (quantitySaveTimersRef.current[assetId]) {
      clearTimeout(quantitySaveTimersRef.current[assetId]);
    }

    quantitySaveTimersRef.current[assetId] = setTimeout(async () => {
      if (quantitySavingRef.current[assetId]) return;

      quantitySavingRef.current[assetId] = true;

      const quantity = Math.max(1, Math.floor(Number(nextQuantity) || 1));

      try {
        const currentAsset =
          assets.find((item) => item.id === assetId) || asset;

        const latestAsset = {
          ...currentAsset,
          quantity,
          rawData: cleanAssetRawData((currentAsset as any).rawData),
        } as AssetItem;

        const payload = buildQuantityPayload(latestAsset, quantity);

        setUploadingAssetIds((prev) =>
          prev.includes(assetId) ? prev : [...prev, assetId],
        );

        const result = await safeApiCall(
          () => projectContentApi.updateAsset(payload),
          payload,
          { type: "updateAsset", projectId },
        );

        await refreshPendingCount();

        if ("offline" in result) {
          setUnsyncedAssetIds((prev) =>
            prev.includes(assetId) ? prev : [...prev, assetId],
          );

          if (downloadedOffline) {
            await upsertOfflineAsset({
              ...latestAsset,
              quantity,
              rawData: cleanAssetRawData(payload.rawData),
              updatedAt: new Date().toISOString(),
            } as any);
          }

          return;
        }

        setAssets((prev) =>
          prev.map((item) =>
            item.id === assetId
              ? {
                  ...item,
                  ...result.asset,
                  quantity,
                  rawData: cleanAssetRawData((result.asset as any).rawData),
                }
              : item,
          ),
        );

        if (downloadedOffline) {
          await upsertOfflineAsset({
            ...result.asset,
            quantity,
            rawData: cleanAssetRawData((result.asset as any).rawData),
          });
        }
      } catch (error: any) {
        showSnackbar(error?.message || "Could not update quantity", "error");

        await loadContents(currentFolderId);
      } finally {
        quantitySavingRef.current[assetId] = false;

        setUploadingAssetIds((prev) => prev.filter((id) => id !== assetId));
      }
    }, 600);
  };

  const changeAssetQuantity = (
    asset: AssetItem,
    direction: "increase" | "decrease",
  ) => {
    const currentQuantity = getAssetQuantity(asset);

    const nextQuantity =
      direction === "increase"
        ? currentQuantity + 1
        : Math.max(1, currentQuantity - 1);

    if (nextQuantity === currentQuantity) return;

    const rawData = cleanAssetRawData((asset as any).rawData);

    const nextAsset = {
      ...asset,
      quantity: nextQuantity,
      rawData,
    } as AssetItem;

    setAssets((prev) =>
      prev.map((item) =>
        item.id === asset.id
          ? {
              ...item,
              quantity: nextQuantity,
              rawData,
            }
          : item,
      ),
    );

    saveQuantityDebounced(nextAsset, nextQuantity);
  };

  const openCreateAssetByCategory = (category: "Vehicle" | "Other") => {
    setCreateAssetRecentKey(null);
    Keyboard.dismiss();

    setEditingAsset(null);
    setAutoOpenCameraForEdit(false);
    setAssetCategoryModalVisible(false);
    setAssetGalleryVisible(false);

    setCreateAssetInitialData({
      ...buildNewAssetInitialData(category),
      code: pendingScannedCode ?? undefined,
    });

    setPendingScannedCode(null);
    setAssetModalVisible(true);
  };

  const handleAssetGalleryPick = (selection: PickedAssetCategory) => {
    Keyboard.dismiss();

    setCreateAssetRecentKey(selection.recentKey ?? null);
    setAutoOpenCameraForEdit(false);

    const taxonomyData = buildAssetCategoryInitialData(selection);

    if (assetGalleryMode === "edit" && editingAsset) {
      setCreateAssetInitialData({
        ...mapAssetToDraft(editingAsset),
        client_code:
          editingAsset.client_code ??
          editingAsset.normalizedData?.client_code ??
          editingAsset.rawData?.client_code ??
          null,

        employer:
          editingAsset.employer ??
          editingAsset.normalizedData?.employer ??
          editingAsset.rawData?.employer ??
          "Undefined",

        val_tech_id: editingAsset.val_tech_id ?? null,
        ...taxonomyData,

        rawData:
          (editingAsset as any).rawData &&
          typeof (editingAsset as any).rawData === "object"
            ? cleanAssetRawData((editingAsset as any).rawData)
            : {},
      });
    } else {
      console.log("BARCODE BEFORE OPENING WIZARD:", pendingScannedCode);

      setCreateAssetInitialData({
        ...buildNewAssetInitialData("Other"),
        ...taxonomyData,

        name: selection.name,

        // Barcode is still available here
        code: pendingScannedCode ?? undefined,

        images: createEmptyAssetImages(),
        voiceNotes: [],
      });

      // NOW it is safe to clear it
      setPendingScannedCode(null);
    }

    setAssetGalleryVisible(false);

    requestAnimationFrame(() => {
      setAutoOpenCameraForEdit(false);
      setAssetModalVisible(true);
    });
  };

  return (
    <SafeAreaView style={styles.flex} edges={["left", "right", "bottom"]}>
      <TouchableWithoutFeedback
        onPress={() => {
          setShowFullProjectName(false);
          Keyboard.dismiss();
        }}
      >
        <View style={styles.container}>
          {/* ── Header ── */}
          <View style={styles.headerRow}>
            <View style={styles.titleWrap}>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={(e) => {
                  e.stopPropagation?.();
                  setShowFullProjectName(true);
                }}
              >
                <Text
                  style={styles.title}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                >
                  {projectName}
                </Text>
              </TouchableOpacity>

              {showFullProjectName && (
                <View style={styles.fullTitlePopup}>
                  <Text style={styles.fullTitleText}>{projectName}</Text>
                </View>
              )}

              <Text style={styles.subtitle}>
                {t("folderAssetScreen.header.subtitle")}
              </Text>
            </View>

            <TouchableOpacity
              style={styles.dashboardBtn}
              onPress={() => router.push("/(app)/project")}
              activeOpacity={0.85}
            >
              <Text style={styles.dashboardBtnText}>
                {t("folderAssetScreen.header.dashboardBtn")}
              </Text>
            </TouchableOpacity>
          </View>

          {downloadedOffline && !isOnline && (
            <Text style={styles.offlineModeText}>
              {t("folderAssetScreen.offline.badge")}
            </Text>
          )}

          <View style={styles.pendingBadge}>
            <Ionicons
              name="ellipse"
              size={12}
              color={isOnline ? "#4CAF50" : "#888"}
              style={styles.networkIndicator}
            />
            <View style={{ flex: 1 }}>
              <Text style={styles.pendingText}>
                {t("folderAssetScreen.sync.pendingAssets", {
                  count: pendingCount,
                  plural: pendingCount !== 1 ? "s" : "",
                })}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => handleSyncNow(false)}
              style={styles.syncBtn}
              disabled={isSyncing || connectivityIsSyncing}
            >
              {isSyncing || connectivityIsSyncing ? (
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <ActivityIndicator size="small" color="#ffffff" />

                  <Text style={styles.syncBtnText}>
                    {" "}
                    {t("folderAssetScreen.sync.syncing")}
                  </Text>
                </View>
              ) : (
                <Text style={styles.syncBtnText}>
                  {t("folderAssetScreen.sync.syncNow")}
                </Text>
              )}
            </TouchableOpacity>
          </View>

          {/* ── Breadcrumb ── */}
          <View style={styles.breadcrumbRow}>
            {path
              .filter(
                (_, index) => !(index === 0 && adminRootFolderIdRef.current),
              )
              .map((crumb, visibleIndex) => {
                const realIndex = adminRootFolderIdRef.current
                  ? visibleIndex + 1
                  : visibleIndex;

                return (
                  <TouchableOpacity
                    key={`${crumb.id ?? "root"}-${realIndex}`}
                    onPress={() => goToPathIndex(realIndex)}
                  >
                    <Text style={styles.breadcrumbText}>
                      {crumb.name}
                      {visibleIndex <
                      path.filter(
                        (_, index) =>
                          !(index === 0 && adminRootFolderIdRef.current),
                      ).length -
                        1
                        ? " / "
                        : ""}
                    </Text>
                  </TouchableOpacity>
                );
              })}
          </View>

          {/* ── Filter row ── */}
          <View style={styles.filterRow}>
            {(["all", "done", "incomplete", "not_present"] as const).map(
              (f) => (
                <TouchableOpacity
                  key={f}
                  style={[
                    styles.filterBtn,
                    filter === f && styles.filterBtnActive,
                  ]}
                  onPress={() => setFilter(f)}
                >
                  <Text
                    style={[
                      styles.filterText,
                      filter === f && styles.filterTextActive,
                    ]}
                  >
                    {t(`folderAssetScreen.filter.${f}`)} ({assetStats[f]})
                  </Text>
                </TouchableOpacity>
              ),
            )}
          </View>

          {/* ── Advanced search row ── */}
          <View style={styles.advancedSearchRow}>
            <View style={styles.searchInputWrap}>
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder={
                  searchByValTechId
                    ? t("folderAssetScreen.search.placeholderValTechId")
                    : selectedRawDataFilters.length > 0
                      ? t("folderAssetScreen.search.placeholderWithKey", {
                          key: selectedRawDataFilters
                            .map((filter) => `${filter.key}: ${filter.value}`)
                            .join(", "),
                        })
                      : t("folderAssetScreen.search.placeholderAll")
                }
                placeholderTextColor="#767B91"
                style={[
                  styles.advancedSearchInput,
                  !!searchQuery.trim() && { paddingRight: 70 },
                ]}
              />

              {!!searchQuery.trim() && (
                <TouchableOpacity
                  style={styles.searchClearBtn}
                  onPress={() => {
                    setSearchQuery("");
                    setDebouncedSearchQuery("");
                    setAdvancedSearchResults([]);
                  }}
                  activeOpacity={0.8}
                >
                  <Ionicons name="close-circle" size={18} color={MUTED} />
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={[
                  styles.searchIdToggle,
                  searchByValTechId && styles.searchIdToggleActive,
                ]}
                onPress={() => setSearchByValTechId((prev) => !prev)}
                activeOpacity={0.8}
                accessibilityRole="switch"
                accessibilityState={{ checked: searchByValTechId }}
                accessibilityLabel={t(
                  "folderAssetScreen.search.placeholderValTechId",
                )}
              >
                <Text
                  style={[
                    styles.searchIdToggleText,
                    searchByValTechId && { color: "#fff" },
                  ]}
                >
                  ID
                </Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.rawKeyPicker}
              onPress={() => setRawKeyModalVisible(true)}
            >
              <Text style={styles.rawKeyPickerText} numberOfLines={1}>
                {selectedRawDataFilters.length > 0
                  ? `${selectedRawDataFilters.length} selected`
                  : t("folderAssetScreen.search.fieldPickerLabel")}
              </Text>
              <Ionicons name="chevron-down" size={14} color="#2A324B" />
            </TouchableOpacity>
          </View>

          {!mediaViewerVisible && (
            <>
              {/* ── Content ── */}
              {loading && folders.length === 0 && assets.length === 0 ? (
                <View
                  style={[
                    styles.listContent,
                    { paddingBottom: 120 + insets.bottom },
                  ]}
                >
                  <View style={styles.gridWrap}>{renderSkeletons()}</View>
                </View>
              ) : (
                <>
                  {isAdvancedSearching ? (
                    /* ── Advanced search results list ── */
                    <FlatList
                      key={`cols-${FLAT_COLUMNS}`}
                      data={advancedSearchListItems}
                      keyExtractor={(item) =>
                        `advanced-${item.id} +- ${item.updatedAt}`
                      }
                      numColumns={FLAT_COLUMNS}
                      onEndReached={loadMoreAdvancedResults}
                      onEndReachedThreshold={0.4}
                      refreshControl={
                        <RefreshControl
                          refreshing={advancedSearchLoading}
                          onRefresh={() => runAdvancedSearch(1, false)}
                        />
                      }
                      contentContainerStyle={[
                        styles.searchListContent,
                        { paddingBottom: 120 + insets.bottom },
                      ]}
                      ListFooterComponent={
                        advancedSearchLoading ? (
                          <ActivityIndicator
                            color="#2A324B"
                            style={{ marginVertical: 18 }}
                          />
                        ) : null
                      }
                      ListEmptyComponent={
                        !advancedSearchLoading ? (
                          <View style={styles.emptyWrap}>
                            <Text style={styles.emptyTitle}>
                              {t(
                                "folderAssetScreen.advancedSearch.noResultsTitle",
                              )}
                            </Text>
                            <Text style={styles.emptyText}>
                              {t(
                                "folderAssetScreen.advancedSearch.noResultsText",
                              )}
                            </Text>
                          </View>
                        ) : null
                      }
                      renderItem={({ item }) => (
                        <TouchableOpacity
                          style={styles.searchResultCard}
                          onPress={() => openEditAsset(item)}
                          activeOpacity={0.85}
                        >
                          {getAssetImageUri(item) ? (
                            <Image
                              source={{ uri: getAssetImageUri(item)! }}
                              style={styles.searchResultImage}
                              resizeMode="cover"
                            />
                          ) : (
                            <View style={styles.searchResultIcon}>
                              <Ionicons
                                name="cube-outline"
                                size={28}
                                color="#020202"
                              />
                            </View>
                          )}
                          <View style={styles.searchResultBody}>
                            <Text
                              style={styles.searchResultTitle}
                              numberOfLines={1}
                            >
                              {item.name ||
                                item.rawData?.["الصنف"] ||
                                item.rawData?.["الوصف"] ||
                                "Unnamed Asset"}
                            </Text>
                            <Text
                              style={styles.searchResultLocation}
                              numberOfLines={2}
                            >
                              {getAssetLocationText(item)}
                            </Text>
                            {selectedRawDataFilters.length > 0 && (
                              <Text
                                style={styles.searchResultMeta}
                                numberOfLines={1}
                              >
                                {selectedRawDataFilters
                                  .map(
                                    (filter) =>
                                      `${filter.key}: ${getRawDataValue(item.rawData, filter.key) ?? "—"}`,
                                  )
                                  .join(" | ")}
                              </Text>
                            )}
                            {(item as any).hasNotes && (
                              <View style={styles.searchResultNotesIndicator}>
                                <Ionicons
                                  name="document-text"
                                  size={12}
                                  color="#5B9BD5"
                                />
                                <Text style={styles.searchResultNotesText}>
                                  Has notes
                                </Text>
                              </View>
                            )}
                          </View>
                          <Ionicons
                            name="chevron-forward"
                            size={20}
                            color="#777"
                          />
                        </TouchableOpacity>
                      )}
                    />
                  ) : (
                    /* ── Grid list ── */
                    <FlatList
                      data={items}
                      keyExtractor={(item) => `${item.itemType}-${item.id}`}
                      numColumns={NUM_COLUMNS}
                      columnWrapperStyle={styles.columnWrapper}
                      refreshControl={
                        <RefreshControl
                          refreshing={refreshing}
                          onRefresh={onRefresh}
                        />
                      }
                      contentContainerStyle={[
                        styles.listContentWithBottomBar,
                        { paddingBottom: 120 + insets.bottom },
                      ]}
                      ListEmptyComponent={
                        <View style={styles.emptyWrap}>
                          <Text style={styles.emptyTitle}>
                            {t("folderAssetScreen.empty.title")}
                          </Text>
                          <Text style={styles.emptyText}>
                            {isRootFolder
                              ? t("folderAssetScreen.empty.messageRoot")
                              : t("folderAssetScreen.empty.messageFolder")}
                          </Text>
                        </View>
                      }
                      renderItem={({ item }) => {
                        if (item.itemType === "folder") {
                          const isOpening = navigatingFolderId === item.id;
                          return (
                            <View style={styles.gridItem}>
                              <TouchableOpacity
                                style={styles.gridCard}
                                onPress={() => openFolder(item)}
                                disabled={!!navigatingFolderId}
                                activeOpacity={0.85}
                              >
                                <View style={styles.iconWrap}>
                                  {isOpening ? (
                                    <ActivityIndicator
                                      size="small"
                                      color={ACC}
                                    />
                                  ) : (
                                    <Ionicons
                                      name="folder"
                                      size={36}
                                      color={ACC}
                                    />
                                  )}
                                </View>
                                <Text
                                  style={styles.gridTitle}
                                  numberOfLines={2}
                                >
                                  {item.name}
                                </Text>
                              </TouchableOpacity>
                            </View>
                          );
                        }

                        return (
                          <View style={styles.gridItem}>
                            <TouchableOpacity
                              style={styles.gridCard}
                              onPress={() => {
                                if (getValidAssetMedia(item).length > 0) {
                                  openAssetMediaViewer(item); // has images/video -> view
                                } else {
                                  openEditAsset(item); // no media -> edit
                                }
                              }}
                              activeOpacity={0.85}
                            >
                              {getAssetImageUri(item) ? (
                                <Image
                                  source={{ uri: getAssetImageUri(item)! }}
                                  style={styles.assetImageBackground}
                                  resizeMode="cover"
                                />
                              ) : (
                                <View style={styles.iconWrap}>
                                  <Ionicons
                                    name="cube-outline"
                                    size={36}
                                    color={!item.isPresent ? "#FF4444" : "#fff"}
                                  />
                                </View>
                              )}

                              {/* ── Uploading overlay ── */}
                              {isAssetUploading(item) && (
                                <View
                                  style={styles.uploadingOverlay}
                                  pointerEvents="none"
                                >
                                  <ActivityIndicator
                                    size="small"
                                    color="#ffffff"
                                  />
                                </View>
                              )}

                              {!item.isPresent && (
                                <View style={styles.notPresentOverlay} />
                              )}

                              <View style={styles.assetNameOverlay}>
                                <Text
                                  style={styles.gridTitleOverlay}
                                  numberOfLines={2}
                                >
                                  {item.name}
                                </Text>
                              </View>

                              {getValidAssetMedia(item).length > 0 && (
                                <View style={styles.photoCountBadge}>
                                  <Text style={styles.photoCountText}>
                                    {getValidAssetMedia(item).length}
                                  </Text>
                                </View>
                              )}
                              {(item as any).hasNotes && (
                                <View style={styles.notesBadge}>
                                  <Ionicons
                                    name="document-text"
                                    size={12}
                                    color="#fff"
                                  />
                                </View>
                              )}

                              <TouchableOpacity
                                style={styles.assetMenuBtn}
                                onPress={(e) => {
                                  e.stopPropagation();
                                  openAssetMenu(item);
                                }}
                                activeOpacity={0.8}
                              >
                                {deletingAssetId === item.id ? (
                                  <ActivityIndicator
                                    size="small"
                                    color="#fff"
                                  />
                                ) : (
                                  <Ionicons
                                    name="ellipsis-vertical"
                                    size={25}
                                    color="#fff"
                                  />
                                )}
                              </TouchableOpacity>

                              {getValidAssetMedia(item).length > 0 && (
                                <TouchableOpacity
                                  style={styles.assetViewBtn}
                                  onPress={(e) => {
                                    e.stopPropagation();
                                    openAssetMediaViewer(item);
                                  }}
                                  activeOpacity={0.8}
                                >
                                  <Ionicons
                                    name="eye-outline"
                                    size={14}
                                    color="#fff"
                                  />
                                </TouchableOpacity>
                              )}

                              {normalizeAssetType((item as any).assetType) !==
                                "vehicle" && (
                                <TouchableOpacity
                                  activeOpacity={1}
                                  style={styles.assetQuantityControl}
                                  onPress={(e) => e.stopPropagation()}
                                >
                                  <TouchableOpacity
                                    style={styles.assetQuantityBtn}
                                    onPress={(e) => {
                                      e.stopPropagation();
                                      if (isAssetUploading(item)) return;
                                      changeAssetQuantity(item, "decrease");
                                    }}
                                    disabled={
                                      getAssetQuantity(item) <= 1 ||
                                      isAssetUploading(item)
                                    }
                                    activeOpacity={0.8}
                                  >
                                    <Ionicons
                                      name="remove"
                                      size={20}
                                      color={
                                        getAssetQuantity(item) <= 1
                                          ? "#9CA3AF"
                                          : TEXT
                                      }
                                    />
                                  </TouchableOpacity>

                                  <Text style={styles.assetQuantityText}>
                                    {getAssetQuantity(item)}
                                  </Text>

                                  <TouchableOpacity
                                    style={styles.assetQuantityBtn}
                                    onPress={(e) => {
                                      e.stopPropagation();
                                      if (isAssetUploading(item)) return;
                                      changeAssetQuantity(item, "increase");
                                    }}
                                    disabled={isAssetUploading(item)}
                                    activeOpacity={0.8}
                                  >
                                    <Ionicons
                                      name="add"
                                      size={20}
                                      color={TEXT}
                                    />
                                  </TouchableOpacity>
                                </TouchableOpacity>
                              )}

                              <View style={styles.syncTickBadge}>
                                {isAssetUploading(item) ? (
                                  <ActivityIndicator
                                    size="small"
                                    color="#ffffff"
                                  />
                                ) : (
                                  <Ionicons
                                    name={
                                      isAssetSynced(item)
                                        ? "checkmark-done"
                                        : "checkmark"
                                    }
                                    size={12}
                                    color={
                                      isAssetSynced(item)
                                        ? "#F7C59F"
                                        : "#9CA3AF"
                                    }
                                  />
                                )}
                              </View>
                            </TouchableOpacity>
                          </View>
                        );
                      }}
                    />
                  )}
                </>
              )}

              {/* ── Scan FAB ── */}
              <TouchableOpacity
                style={[
                  styles.scanFab,
                  { bottom: Math.max(insets.bottom, 0) + 46 },
                ]}
                onPress={() => setCodeScannerVisible(true)}
                activeOpacity={0.85}
              >
                <Ionicons name="barcode-outline" size={22} color="#ffffff" />
              </TouchableOpacity>

              {/* ── Back button ── */}
              <TouchableOpacity
                onPress={handleBackPress}
                activeOpacity={1}
                style={[
                  styles.backButton,
                  { bottom: Math.max(insets.bottom, 0) + 46 },
                ]}
              >
                <Text style={styles.backText}>
                  {isAdvancedSearching
                    ? t("folderAssetScreen.actions.clear") || "Clear"
                    : t("folderAssetScreen.actions.back")}
                </Text>
              </TouchableOpacity>

              {/* ── Bottom action bar (inside folder only) ── */}
              {!isRootFolder && (
                <View
                  style={[
                    styles.bottomActionBar,
                    { bottom: Math.max(insets.bottom, 0) - 30 },
                  ]}
                >
                  <TouchableOpacity
                    style={styles.primaryBtn}
                    onPress={openFolderModal}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.primaryBtnText}>
                      {t("folderAssetScreen.actions.newFolder")}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() => {
                      Keyboard.dismiss();

                      setEditingAsset(null);
                      setAutoOpenCameraForEdit(false);
                      setPendingScannedCode(null);

                      setAssetGalleryVisible(false);
                      setCreateAssetInitialData(undefined);

                      setAssetCategoryModalVisible(true);
                    }}
                    activeOpacity={0.85}
                  >
                    <MaterialIcons
                      name="photo-camera"
                      size={18}
                      color="#0a0909"
                      style={{ marginRight: 8 }}
                    />
                    <Text style={styles.secondaryBtnText}>
                      {t("folderAssetScreen.actions.newAsset")}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </>
          )}

          {/* ── Create folder modal ── */}
          <Modal
            visible={folderModalVisible}
            animationType="fade"
            transparent
            statusBarTranslucent
            onRequestClose={() => setFolderModalVisible(false)}
            onShow={() => {
              setTimeout(() => folderInputRef.current?.focus(), 80);
            }}
          >
            <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
              <View style={styles.modalOverlay}>
                <KeyboardAvoidingView
                  style={styles.modalKeyboardWrap}
                  behavior={Platform.OS === "ios" ? "padding" : "height"}
                  keyboardVerticalOffset={Platform.OS === "ios" ? 10 : 0}
                >
                  <TouchableWithoutFeedback>
                    <View
                      style={[
                        styles.modalCard,
                        {
                          width: folderModalWidth,
                          maxHeight: folderModalMaxHeight,
                          minHeight: 180,
                          borderRadius: isSmallScreen ? 18 : 24,
                          padding: isSmallScreen ? 14 : 18,
                        },
                      ]}
                    >
                      <Text style={styles.modalTitle}>
                        {t("folderAssetScreen.folderModal.title")}
                      </Text>
                      <TextInput
                        ref={folderInputRef}
                        style={[
                          styles.input,
                          {
                            fontSize: isSmallScreen ? 14 : 16,
                            minHeight: isSmallScreen ? 46 : 52,
                          },
                        ]}
                        placeholder={t(
                          "folderAssetScreen.folderModal.placeholder",
                        )}
                        placeholderTextColor="#767B91"
                        value={folderName}
                        onChangeText={setFolderName}
                        returnKeyType="done"
                        blurOnSubmit={false}
                        showSoftInputOnFocus
                        onSubmitEditing={handleCreateFolder}
                      />

                      <View style={styles.modalActions}>
                        <TouchableOpacity
                          style={styles.modalCancelBtn}
                          onPress={() => {
                            Keyboard.dismiss();
                            setFolderModalVisible(false);
                          }}
                        >
                          <Text style={styles.modalCancelText}>
                            {t("folderAssetScreen.folderModal.cancel")}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.modalSaveBtn}
                          onPress={handleCreateFolder}
                        >
                          <Text style={styles.modalSaveText}>
                            {t("folderAssetScreen.folderModal.create")}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </TouchableWithoutFeedback>
                </KeyboardAvoidingView>
              </View>
            </TouchableWithoutFeedback>
          </Modal>

          <Modal
            visible={assetMenuVisible}
            transparent
            animationType="fade"
            onRequestClose={closeAssetMenu}
          >
            <TouchableWithoutFeedback onPress={closeAssetMenu}>
              <View style={styles.menuOverlay}>
                <TouchableWithoutFeedback>
                  <View style={styles.assetMenuCard}>
                    <TouchableOpacity
                      style={styles.assetMenuOption}
                      onPress={() => {
                        if (selectedAssetForMenu) {
                          openAssetMediaViewer(selectedAssetForMenu);
                        }
                      }}
                    >
                      <Ionicons name="eye-outline" size={20} color={TEXT} />
                      <Text style={styles.assetMenuOptionText}>View</Text>
                    </TouchableOpacity>

                    {selectedAssetForMenu &&
                      getValidAssetMedia(selectedAssetForMenu).length > 0 && (
                        <TouchableOpacity
                          style={styles.assetMenuOption}
                          onPress={() => {
                            const asset = selectedAssetForMenu;
                            closeAssetMenu();
                            if (asset) openEditAsset(asset); // has media -> plain edit, no auto camera
                          }}
                        >
                          <Ionicons
                            name="create-outline"
                            size={20}
                            color={TEXT}
                          />
                          <Text style={styles.assetMenuOptionText}>Edit</Text>
                        </TouchableOpacity>
                      )}

                    <TouchableOpacity
                      style={styles.assetMenuOption}
                      onPress={() => {
                        if (selectedAssetForMenu) {
                          handleDeleteAsset(selectedAssetForMenu);
                        }
                      }}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={20}
                        color="#FF4444"
                      />
                      <Text
                        style={[
                          styles.assetMenuOptionText,
                          { color: "#FF4444" },
                        ]}
                      >
                        Delete
                      </Text>
                    </TouchableOpacity>
                  </View>
                </TouchableWithoutFeedback>
              </View>
            </TouchableWithoutFeedback>
          </Modal>

          <Modal
            visible={mediaViewerVisible}
            transparent={false}
            animationType="fade"
            onRequestClose={closeMediaViewer}
          >
            <View style={styles.viewerContainer}>
              <FlatList
                data={viewerMedia}
                keyExtractor={(_, index) => `media-${index}`}
                showsVerticalScrollIndicator={false}
                pagingEnabled
                snapToAlignment="start"
                decelerationRate="fast"
                onViewableItemsChanged={({ viewableItems }) => {
                  if (viewableItems.length > 0) {
                    setActiveMediaIndex(viewableItems[0].index ?? 0);
                  }
                }}
                viewabilityConfig={{ itemVisiblePercentThreshold: 50 }}
                contentContainerStyle={{ flexGrow: 1 }}
                renderItem={({ item }) => (
                  <View
                    style={{
                      width: SCREEN_WIDTH,
                      height: Dimensions.get("window").height,
                      justifyContent: "center",
                      alignItems: "center",
                      backgroundColor: "#000",
                    }}
                  >
                    {item.mediaType === "video" ? (
                      <MediaVideoPlayer key={item.uri} uri={item.uri} />
                    ) : (
                      <ImageViewer
                        imageUrls={[
                          {
                            url: item.uri,
                          },
                        ]}
                        index={0}
                        enableSwipeDown={false}
                        enablePreload
                        saveToLocalByLongPress={false}
                        backgroundColor="#000000"
                        renderIndicator={() => <View />}
                        loadingRender={() => (
                          <ActivityIndicator size="large" color="#ffffff" />
                        )}
                        style={{
                          width: SCREEN_WIDTH,
                          height: Dimensions.get("window").height,
                        }}
                      />
                    )}
                  </View>
                )}
              />

              {/* Indicator */}
              <View style={styles.viewerIndicator}>
                <Text style={styles.viewerIndicatorText}>
                  {activeMediaIndex + 1} / {viewerMedia.length}
                </Text>
              </View>

              {/* Close button */}
              <TouchableOpacity
                style={styles.viewerCloseBtn}
                onPress={closeMediaViewer}
              >
                <Ionicons name="close" size={26} color="#fff" />
              </TouchableOpacity>
            </View>
          </Modal>

          {/* ── Raw key picker modal ── */}
          <Modal
            visible={rawKeyModalVisible}
            animationType="fade"
            transparent
            onRequestClose={() => setRawKeyModalVisible(false)}
          >
            <TouchableWithoutFeedback
              onPress={() => setRawKeyModalVisible(false)}
            >
              <View style={styles.modalOverlay}>
                <TouchableWithoutFeedback>
                  <View style={styles.rawKeyModalCard}>
                    <Text style={styles.modalTitle}>
                      {activeRawDataKey
                        ? activeRawDataKey
                        : t("folderAssetScreen.fieldModal.title")}
                    </Text>

                    {!activeRawDataKey ? (
                      <>
                        <TouchableOpacity
                          style={styles.rawKeyOption}
                          onPress={() => {
                            setSelectedRawDataFilters([]);
                            setActiveRawDataKey(null);
                            setRawDataKeyValues([]);
                          }}
                        >
                          <Text style={styles.rawKeyOptionText}>
                            {t("folderAssetScreen.fieldModal.allValues")}
                          </Text>
                        </TouchableOpacity>

                        <FlatList
                          data={rawDataKeys}
                          keyExtractor={(item) => item}
                          style={{ maxHeight: 360 }}
                          renderItem={({ item }) => (
                            <TouchableOpacity
                              style={styles.rawKeyOption}
                              onPress={async () => {
                                setActiveRawDataKey(item);
                                await collectRawDataValuesForKey(item);
                              }}
                            >
                              <View
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 8,
                                }}
                              >
                                <Text style={styles.rawKeyOptionText}>
                                  {item}
                                </Text>
                                <Ionicons
                                  name="chevron-forward"
                                  size={18}
                                  color="#2A324B"
                                />
                              </View>
                            </TouchableOpacity>
                          )}
                        />
                      </>
                    ) : (
                      <>
                        <TouchableOpacity
                          style={styles.rawKeyOption}
                          onPress={() => {
                            setActiveRawDataKey(null);
                            setRawDataKeyValues([]);
                          }}
                        >
                          <Text style={styles.rawKeyOptionText}>
                            ← Back to keys
                          </Text>
                        </TouchableOpacity>

                        <FlatList
                          data={rawDataKeyValues}
                          keyExtractor={(item) => item}
                          style={{ maxHeight: 360 }}
                          ListEmptyComponent={
                            <Text style={{ color: MUTED, paddingVertical: 14 }}>
                              No values found for this key
                            </Text>
                          }
                          renderItem={({ item }) => {
                            const selected = selectedRawDataFilters.some(
                              (filter) =>
                                filter.key === activeRawDataKey &&
                                filter.value === item,
                            );

                            return (
                              <TouchableOpacity
                                style={styles.rawKeyOption}
                                onPress={() => {
                                  if (!activeRawDataKey) return;

                                  setSelectedRawDataFilters((prev) => {
                                    const exists = prev.some(
                                      (filter) =>
                                        filter.key === activeRawDataKey &&
                                        filter.value === item,
                                    );

                                    if (exists) {
                                      return prev.filter(
                                        (filter) =>
                                          !(
                                            filter.key === activeRawDataKey &&
                                            filter.value === item
                                          ),
                                      );
                                    }

                                    return [
                                      ...prev.filter(
                                        (filter) =>
                                          filter.key !== activeRawDataKey,
                                      ),
                                      {
                                        key: activeRawDataKey,
                                        value: item,
                                      },
                                    ];
                                  });
                                }}
                              >
                                <View
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: 8,
                                  }}
                                >
                                  <Ionicons
                                    name={
                                      selected ? "checkbox" : "square-outline"
                                    }
                                    size={20}
                                    color="#2A324B"
                                  />
                                  <Text style={styles.rawKeyOptionText}>
                                    {item}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            );
                          }}
                        />
                      </>
                    )}

                    {selectedRawDataFilters.length > 0 && (
                      <View style={{ marginTop: 10 }}>
                        <Text
                          style={{
                            color: MUTED,
                            fontSize: 12,
                            marginBottom: 6,
                          }}
                        >
                          Selected filters:
                        </Text>

                        {selectedRawDataFilters.map((filter) => (
                          <Text
                            key={`${filter.key}-${filter.value}`}
                            style={{
                              color: TEXT,
                              fontSize: 12,
                              marginBottom: 4,
                            }}
                          >
                            {filter.key}: {filter.value}
                          </Text>
                        ))}
                      </View>
                    )}

                    <View style={styles.modalActions}>
                      {selectedRawDataFilters.length > 0 && (
                        <TouchableOpacity
                          style={styles.modalCancelBtn}
                          onPress={() => {
                            setSelectedRawDataFilters([]);
                            setActiveRawDataKey(null);
                            setRawDataKeyValues([]);
                            runAdvancedSearch(1, false);
                          }}
                        >
                          <Text style={styles.modalCancelText}>
                            Clear filters
                          </Text>
                        </TouchableOpacity>
                      )}

                      <TouchableOpacity
                        style={[
                          styles.modalSaveBtn,
                          selectedRawDataFilters.length > 0
                            ? null
                            : { flex: 1, marginTop: 14 },
                        ]}
                        onPress={() => {
                          setRawKeyModalVisible(false);
                          setActiveRawDataKey(null);
                          setRawDataKeyValues([]);
                          runAdvancedSearch(1, false);
                        }}
                      >
                        <Text style={styles.modalSaveText}>Done</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </TouchableWithoutFeedback>
              </View>
            </TouchableWithoutFeedback>
          </Modal>

          {/* ── Code scanner modal ── */}
          <CodeScannerModal
            visible={codeScannerVisible}
            loading={codeLookupLoading}
            onClose={() => {
              if (!codeLookupLoading) setCodeScannerVisible(false);
            }}
            onDetected={handleDetectedAssetCode}
          />

          <Modal
            visible={assetCategoryModalVisible}
            transparent
            animationType="fade"
            onRequestClose={() => setAssetCategoryModalVisible(false)}
          >
            <TouchableWithoutFeedback
              onPress={() => setAssetCategoryModalVisible(false)}
            >
              <View style={styles.modalOverlay}>
                <TouchableWithoutFeedback>
                  <View style={styles.assetCategoryCard}>
                    <Text style={styles.assetCategoryTitle}>
                      {t("category.tittle")}
                    </Text>

                    <TouchableOpacity
                      style={styles.assetCategoryOption}
                      onPress={() => openCreateAssetByCategory("Vehicle")}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="car-outline" size={26} color={ACC} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.assetCategoryOptionTitle}>
                          {t("category.vehicle")}
                        </Text>
                        <Text style={styles.assetCategoryOptionSub}>
                          {t("category.vehicleDetails")}
                          {/* Brand, model, year and kilometers */}
                        </Text>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={20}
                        color={MUTED}
                      />
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.assetCategoryOption}
                      onPress={() => openCreateAssetByCategory("Other")}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="cube-outline" size={26} color={ACC} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.assetCategoryOptionTitle}>
                          {t("category.otherTitle")}
                        </Text>
                        <Text style={styles.assetCategoryOptionSub}>
                          {t("category.otherDetails")}
                          {/* Sofa, chair, TV, equipment, etc. */}
                        </Text>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={20}
                        color={MUTED}
                      />
                    </TouchableOpacity>
                  </View>
                </TouchableWithoutFeedback>
              </View>
            </TouchableWithoutFeedback>
          </Modal>

          <AssetGalleryScreen
            visible={assetGalleryVisible}
            projectId={projectId}
            onClose={() => {
              setAssetGalleryVisible(false);
            }}
            onPickAsset={handleAssetGalleryPick}
          />
          {/* ── Asset wizard modal ── */}

          <CreateAssetWizardModal
            firstInputRef={assetWizardInputRef}
            projectId={projectId}
            initialRecentKey={createAssetRecentKey}
            disableAssetName={!!editingAsset && !canEditAssetName}
            visible={assetModalVisible}
            onClose={closeAssetModal}
            onSubmit={(draft, context) =>
              submitAssetInBackground(draft, !!editingAsset, context)
            }
            onSaveAndCreate={saveAndCreateNextAsset}
            onSaveAndNext={saveAndEditNextAsset}
            mode={editingAsset ? "edit" : "create"}
            initialData={
              editingAsset
                ? {
                    ...mapAssetToDraft(editingAsset),
                    ...(createAssetInitialData ?? {}),
                  }
                : createAssetInitialData
            }
            assetLocations={projectAssetLocations}
            conditionOptions={projectConditions}
            autoOpenCamera={autoOpenCameraForEdit}
          />

          {assetFlowLoading && (
            <View style={styles.assetFlowLoadingOverlay}>
              <View style={styles.assetFlowLoadingCard}>
                <ActivityIndicator size="small" color="#ffffff" />
                <Text style={styles.assetFlowLoadingText}>
                  {assetFlowLoadingText || "Loading..."}
                </Text>
              </View>
            </View>
          )}
          <Modal
            visible={workModeSnackbarVisible}
            transparent
            animationType="fade"
            statusBarTranslucent
            presentationStyle="overFullScreen"
            hardwareAccelerated
            onRequestClose={() => closeWorkModeSnackbar(false)}
          >
            <View style={styles.workModeModalOverlay}>
              <View
                style={[
                  styles.workModeSnackbar,
                  {
                    marginBottom: Math.max(insets.bottom, 12) + 12,
                  },
                ]}
              >
                <View style={styles.workModeSnackbarContent}>
                  <View style={styles.workModeSnackbarTextWrap}>
                    <Text style={styles.workModeSnackbarTitle}>
                      {t("asset.chooseWorkMode")}
                    </Text>

                    <Text style={styles.workModeSnackbarMessage}>
                      {t("asset.canChange")}
                    </Text>
                  </View>

                  <View style={styles.workModeSnackbarActions}>
                    <TouchableOpacity
                      style={styles.workModeOnlineButton}
                      onPress={() => {
                        void selectProjectWorkMode("online");
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.workModeOnlineText}>Online</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.workModeOfflineButton}
                      onPress={() => {
                        void selectProjectWorkMode("offline");
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.workModeOfflineText}>Offline</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.workModeCancelButton}
                      onPress={() => closeWorkModeSnackbar(false)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="close" size={18} color="#ffffff" />
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </View>
          </Modal>

          {/* ── Snackbar ── */}
          {snackbar && (
            <View
              style={[
                styles.snackbar,
                snackbar.type === "error"
                  ? styles.snackbarError
                  : snackbar.type === "success"
                    ? styles.snackbarSuccess
                    : styles.snackbarInfo,
              ]}
            >
              <Text style={styles.snackbarText}>{snackbar.message}</Text>
            </View>
          )}
        </View>
      </TouchableWithoutFeedback>
    </SafeAreaView>
  );
}

const ACC = "#2A324B";
const SURFACE = "#E1E5EE";
const BORDER = "#C7CCDB";
const TEXT = "#2A324B";
const MUTED = "#767B91";
const SOFT = "#F7C59F";

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: "#ffffff" },
  container: { flex: 1, paddingHorizontal: 10, paddingTop: 0 },

  scanFab: {
    position: "absolute",
    right: 20,
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: ACC,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: ACC,
    zIndex: 20,
    elevation: 8,
  },

  filterRow: {
    flexDirection: "row",
    gap: 2,
    marginBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: BORDER,
  },

  assetCategoryCard: {
    width: "90%",
    maxWidth: 420,
    backgroundColor: "#ffffff",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 16,
  },

  assetCategoryTitle: {
    color: TEXT,
    fontSize: 16,
    fontWeight: "800",
    marginBottom: 14,
  },

  assetFlowLoadingOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(42,50,75,0.18)",
    zIndex: 9998,
    elevation: 30,
  },

  assetFlowLoadingCard: {
    minWidth: 190,
    minHeight: 54,
    borderRadius: 16,
    backgroundColor: "rgba(42,50,75,0.94)",
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },

  assetFlowLoadingText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "700",
  },

  assetCategoryOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
  },

  assetCategoryOptionTitle: {
    color: TEXT,
    fontSize: 15,
    fontWeight: "800",
  },

  assetCategoryOptionSub: {
    color: MUTED,
    fontSize: 11,
    marginTop: 2,
  },

  videoPlayer: {
    width: "100%",
    height: "100%",
    backgroundColor: "#000",
  },

  assetQuantityControl: {
    position: "absolute",
    top: 30, // just below photoCountBadge (top: 6, ~22px tall)
    bottom: 30, // just above syncTickBadge (bottom: 6, 20px tall)
    right: 6,
    width: 55,
    borderRadius: 11,
    backgroundColor: "rgba(247,197,159,0.96)",
    // backgroundColor: "rgba(209, 32, 38, 0.18)",
    borderWidth: 1,
    borderColor: "rgba(42,50,75,0.18)",
    flexDirection: "column", // vertical stack now
    alignItems: "center", // align to right
    justifyContent: "flex-start",
    overflow: "hidden",
    zIndex: 16,
  },

  assetQuantityBtn: {
    width: 35,
    height: 38,
    borderRadius: 8,
    backgroundColor: "rgba(42,50,75,0.18)",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 7,
  },

  assetQuantityText: {
    minWidth: 50,
    maxWidth: 50,
    textAlign: "center",
    color: TEXT,
    fontSize: 15,
    fontWeight: "900",
    marginTop: 10,
    // backgroundColor: "red",
  },
  filterBtn: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: "transparent",
    alignItems: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  filterBtnActive: {
    borderBottomColor: ACC,
  },
  filterText: {
    color: MUTED,
    fontSize: 8,
    fontWeight: "500",
  },

  filterTextActive: {
    color: ACC,
    fontWeight: "700",
  },

  searchInput: {
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: TEXT,
    fontSize: 14,
    marginBottom: 12,
  },

  subtitle: { color: MUTED, marginTop: 0, marginBottom: 4, fontSize: 10 },

  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
    position: "relative",
    zIndex: 50,
  },

  uploadingOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    // backgroundColor: "rgba(42,50,75,0.55)",
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 20,
  },

  titleWrap: {
    flex: 1,
    marginRight: 10,
    position: "relative",
    zIndex: 60,
  },
  title: {
    fontSize: 15,
    fontWeight: "400",
    color: TEXT,
    marginTop: 4,
    textTransform: "uppercase",
    maxWidth: "100%",
  },

  assetViewBtn: {
    position: "absolute",
    bottom: 6,
    left: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "rgba(42,50,75,0.75)",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 30,
  },
  fullTitlePopup: {
    position: "absolute",
    top: 24,
    left: 0,
    right: -120,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    zIndex: 999,
    elevation: 12,
  },

  fullTitleText: {
    color: TEXT,
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 18,
  },

  viewerSingleImage: {
    width: "100%",
    height: "100%",
    backgroundColor: "#000",
  },

  viewerNavRow: {
    position: "absolute",
    left: 20,
    right: 20,
    top: "50%",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },

  viewerNavBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },

  viewerNavBtnDisabled: {
    opacity: 0.25,
  },
  dashboardBtn: {
    backgroundColor: ACC,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: ACC,
    flexShrink: 0,
    zIndex: 40,
  },

  searchInputWrap: {
    flex: 1,
    position: "relative",
  },

  assetMenuBtn: {
    position: "absolute",
    top: 10,
    left: 10,
    width: 30,
    height: 30,
    borderRadius: 13,
    backgroundColor: "rgba(42,50,75,0.75)",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 30,
  },

  menuOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.25)",
    justifyContent: "center",
    alignItems: "center",
  },

  assetMenuCard: {
    width: 190,
    backgroundColor: "#ffffff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: BORDER,
    overflow: "hidden",
  },

  assetMenuOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: BORDER,
  },

  assetMenuOptionText: {
    color: TEXT,
    fontSize: 15,
    fontWeight: "700",
  },

  viewerContainer: {
    flex: 1,
    backgroundColor: "#000",
  },

  viewerCloseBtn: {
    position: "absolute",
    top: 45,
    right: 20,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 20,
  },

  viewerListContent: {
    paddingTop: 80,
    paddingBottom: 40,
  },

  viewerImagePage: {
    width: SCREEN_WIDTH,
    height: 360,
    backgroundColor: "#000",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
  },

  viewerIndicator: {
    position: "absolute",
    top: 50,
    alignSelf: "center",
    backgroundColor: "rgba(0,0,0,0.55)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    zIndex: 30,
  },

  viewerIndicatorText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "600",
  },

  dashboardBtnText: { color: "#ffffff", fontSize: 12, fontWeight: "700" },

  offlineModeBadge: {
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 8,
    borderRadius: 8,
    marginBottom: 10,
  },
  offlineModeText: { color: MUTED, fontSize: 12 },

  pendingBadge: {
    flexDirection: "row",
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 8,
    borderRadius: 8,
    marginBottom: 10,
    alignItems: "center",
  },
  networkIndicator: { marginRight: 8 },
  syncingSubText: { color: MUTED, fontSize: 10, marginTop: 2 },

  syncTickBadge: {
    position: "absolute",
    bottom: 6,
    right: 6,
    backgroundColor: ACC,
    borderRadius: 8,
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 15,
  },
  pendingText: { color: TEXT, fontSize: 12, flex: 1 },
  syncBtn: {
    backgroundColor: ACC,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  syncBtnText: { color: "#ffffff", fontSize: 12, fontWeight: "600" },

  breadcrumbRow: { flexDirection: "row", flexWrap: "wrap", marginBottom: 12 },
  breadcrumbText: { color: MUTED, fontSize: 10, fontWeight: "600" },

  listContent: { paddingBottom: 120 },
  listContentWithBottomBar: { paddingBottom: 120 },
  gridWrap: { flexDirection: "row", flexWrap: "wrap" },

  pendingSaveBanner: {
    backgroundColor: SOFT,
    borderColor: SOFT,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 12,
  },
  pendingSaveText: { color: TEXT, fontSize: 12, fontWeight: "600" },

  snackbar: {
    position: "absolute",
    left: 20,
    right: 20,
    bottom: 100,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 8,
  },
  snackbarText: { color: "#ffffff", fontSize: 13, fontWeight: "600" },
  snackbarSuccess: { backgroundColor: ACC },
  snackbarError: { backgroundColor: "#FF6B6B" },
  snackbarInfo: { backgroundColor: MUTED },

  columnWrapper: { gap: GRID_GAP, marginBottom: GRID_GAP },
  gridItem: { width: ITEM_SIZE, marginBottom: GRID_GAP },
  gridCard: {
    width: "100%",
    height: ITEM_SIZE,
    backgroundColor: SURFACE,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: BORDER,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    overflow: "hidden",
  },
  iconWrap: {
    width: 48,
    height: 48,
    marginBottom: 10,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  gridTitle: {
    color: TEXT,
    fontSize: 12,
    textAlign: "center",
    lineHeight: 14,
    fontWeight: "500",
  },

  skeletonIconGrid: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: BORDER,
    marginBottom: 10,
  },
  skeletonTitleGrid: {
    width: "80%",
    height: 10,
    borderRadius: 6,
    backgroundColor: BORDER,
  },

  emptyWrap: { paddingTop: 60, alignItems: "center", width: "100%" },
  emptyTitle: { color: TEXT, fontSize: 12, fontWeight: "700" },
  emptyText: { color: MUTED, marginTop: 8, fontSize: 10 },

  bottomActionBar: {
    position: "absolute",
    left: 20,
    right: 20,
    flexDirection: "row",
    gap: 5,
    borderColor: BORDER,
    borderRadius: 15,
  },
  primaryBtn: {
    flex: 1,
    backgroundColor: ACC,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
  },
  primaryBtnText: {
    color: "#ffffff",
    fontSize: 13,
    fontFamily: fonts.inter.semiBold as unknown as string,
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: ACC,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: "#ffffff",
  },
  secondaryBtnText: {
    color: ACC,
    fontSize: 13,
    fontFamily: fonts.inter.semiBold as unknown as string,
  },

  modalOverlay: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    // paddingHorizontal: 16,
    // paddingVertical: 24,
    backgroundColor: "rgba(0,0,0,0.45)",
    paddingBottom: 60,
  },
  modalKeyboardWrap: {
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    // paddingBottom: 70,
    // backgroundColor: "rgba(241, 23, 23, 0.45)",
  },
  modalCard: {
    backgroundColor: "#ffffff",
    padding: 15,
    paddingBottom: 18,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    borderColor: BORDER,
  },
  modalTitle: { color: TEXT, fontSize: 15, marginBottom: 8 },
  input: {
    backgroundColor: SURFACE,
    color: TEXT,
    fontSize: 14,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: BORDER,
  },
  modalActions: { flexDirection: "row", gap: 10, marginTop: 14 },
  modalCancelBtn: {
    flex: 1,
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 10,
    alignItems: "center",
    paddingVertical: 10,
  },
  modalCancelText: { color: TEXT, fontSize: 15, fontWeight: "600" },
  modalSaveBtn: {
    flex: 1,
    backgroundColor: ACC,
    borderRadius: 10,
    alignItems: "center",
    paddingVertical: 10,
  },
  modalSaveText: { color: "#ffffff", fontSize: 15, fontWeight: "600" },

  assetImageBackground: {
    position: "absolute",
    top: 4,
    left: 9,
    right: 1,
    bottom: 1,
    width: "100%",
    height: "100%",
    borderRadius: 15,
    zIndex: 1,
  },
  assetNameOverlay: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
    zIndex: 10,
    backgroundColor: "rgba(42,50,75,0.65)",
  },
  gridTitleOverlay: {
    color: "#ffffff",
    fontSize: 11,
    textAlign: "center",
    lineHeight: 14,
    fontWeight: "500",
  },
  notPresentOverlay: {
    position: "absolute",
    top: 6,
    left: 6,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: "#FF4444",
    borderWidth: 2,
    borderColor: "#ffffff",
    zIndex: 10,
  },
  photoCountBadge: {
    position: "absolute",
    top: 6,
    right: 6,
    backgroundColor: "rgba(42,50,75,0.75)",
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    zIndex: 10,
  },
  photoCountText: { color: "#ffffff", fontSize: 10, fontWeight: "600" },
  notesBadge: {
    position: "absolute",
    top: 6,
    right: 50,
    backgroundColor: "#5B9BD5",
    borderRadius: 8,
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 10,
  },

  backButton: {
    backgroundColor: SOFT,
    borderRadius: 10,
    padding: 8,
    position: "absolute",
    left: 20,
    zIndex: 20,
  },
  backText: { fontSize: 16, fontWeight: "600", color: TEXT },

  rawKeyModalCard: {
    width: "85%",
    maxHeight: "70%",
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: BORDER,
    alignSelf: "center",
    justifyContent: "center",
  },
  rawKeyOption: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: BORDER,
  },
  rawKeyOptionText: { color: TEXT, fontSize: 15, fontWeight: "600" },

  advancedSearchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  searchClearBtn: {
    position: "absolute",
    right: 46,
    top: 0,
    bottom: 0,
    justifyContent: "center",
    alignItems: "center",
  },
  searchIdToggle: {
    position: "absolute",
    right: 8,
    top: 8,
    width: 30,
    height: 28,
    borderRadius: 8,
    backgroundColor: SOFT,
    justifyContent: "center",
    alignItems: "center",
  },
  searchIdToggleActive: { backgroundColor: TEXT },
  searchIdToggleText: { color: TEXT, fontSize: 12, fontWeight: "800" },
  advancedSearchInput: {
    height: 44,
    borderRadius: 14,
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    color: TEXT,
    paddingLeft: 14,
    paddingRight: 44,
    fontSize: 14,
  },

  rawKeyPicker: {
    height: 44,
    minWidth: 96,
    maxWidth: 140,
    borderRadius: 14,
    backgroundColor: SOFT,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  rawKeyPickerText: {
    color: TEXT,
    fontWeight: "800",
    fontSize: 12,
    maxWidth: 95,
  },

  searchListContent: { paddingTop: 4 },
  searchResultCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: SURFACE,
    borderRadius: 16,
    padding: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: BORDER,
  },
  searchResultImage: {
    width: 54,
    height: 54,
    borderRadius: 12,
    backgroundColor: BORDER,
  },
  searchResultIcon: {
    width: 54,
    height: 54,
    borderRadius: 12,
    backgroundColor: BORDER,
    alignItems: "center",
    justifyContent: "center",
  },
  searchResultBody: { flex: 1, marginLeft: 12 },
  searchResultTitle: { color: TEXT, fontSize: 14, fontWeight: "800" },
  searchResultLocation: { color: MUTED, fontSize: 12, marginTop: 3 },
  searchResultMeta: {
    color: ACC,
    fontSize: 11,
    marginTop: 4,
    fontWeight: "700",
  },
  searchResultNotesIndicator: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 6,
    gap: 4,
  },
  searchResultNotesText: {
    color: "#5B9BD5",
    fontSize: 11,
    fontWeight: "600",
  },

  pendingLoaderText: {
    color: TEXT,
    fontSize: 14,
    fontWeight: "bold",
    marginLeft: 4,
  },

  workModeModalOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.15)",
    paddingHorizontal: 12,
  },

  workModeSnackbar: {
    position: "absolute",
    left: 12,
    right: 12,
    zIndex: 9999,
    elevation: 20,
  },

  workModeSnackbarContent: {
    backgroundColor: "#2A324B",
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.24,
    shadowRadius: 8,
    elevation: 8,
  },

  workModeSnackbarTextWrap: {
    marginBottom: 12,
  },

  workModeSnackbarTitle: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "700",
    marginBottom: 3,
  },

  workModeSnackbarMessage: {
    color: "#E1E5EE",
    fontSize: 12,
    lineHeight: 17,
  },

  workModeSnackbarActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },

  workModeOnlineButton: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 38,
    borderRadius: 10,
    backgroundColor: "#ffffff",
  },

  workModeOnlineText: {
    color: "#2A324B",
    fontSize: 13,
    fontWeight: "700",
  },

  workModeOfflineButton: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 38,
    borderRadius: 10,
    backgroundColor: "#F7C59F",
  },

  workModeOfflineText: {
    color: "#2A324B",
    fontSize: 13,
    fontWeight: "700",
  },

  workModeCancelButton: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
});
