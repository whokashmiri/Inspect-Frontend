// CreateAssetWizardModal.tsx
import React, { RefObject, useEffect, useMemo, useRef, useState } from "react";
import { compressAssetImage } from "./utils/compressImage";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Alert,
  Image,
  ScrollView,
  Platform,
  useWindowDimensions,
  KeyboardAvoidingView,
  TouchableWithoutFeedback,
  Keyboard,
  LayoutChangeEvent,
  ActivityIndicator,
  StyleSheet,
} from "react-native";
import { projectContentApi } from "../../api/api";

import { Audio } from "expo-av";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import AssetCameraModal from "./AssetCameraModal";
import AssetGalleryScreen, { PickedAssetCategory } from "./AssetGalleryScreen";
import CodeScannerModal from "../components/CodeScannerModal";
import { normalizeCode } from "../components/utils/codeScannerUtils";

import OtherAssetForm, {
  cleanOtherAssetDraft,
  getEffectiveAssetLocation,
} from "./forms/OtherAssetForm";
import VehicleAssetForm from "./forms/VehicleAssetForm";

import { AssetDraft, AssetMediaInput, AssetType } from "./utils/types";
import { AudioModule, RecordingPresets, useAudioRecorder } from "expo-audio";

type CameraMode = "photos" | "scan";

type PhotoSlot =
  | "main"
  | "plate"
  | "details"
  | "odometer"
  | "brand"
  | "other"
  | "quick"
  | null;

type AssetSaveContext = {
  recentKey?: string;
};

const DEFAULT_CONDITIONS = [
  "New",
  "Excellent",
  "Very Good",
  "Good",
  "Acceptable",
  "Poor",
  "Scrape",
];

const CONDITION_TRANSLATION_KEYS: Record<string, string> = {
  new: "conditions.condition.new",
  excellent: "conditions.condition.excellent",
  good: "conditions.condition.good",
  poor: "conditions.condition.poor",
  "very good": "conditions.condition.veryGood",
  acceptable: "conditions.condition.acceptable",
  scrape: "conditions.condition.scrape",
};

const translateCondition = (value: string, t: (k: string) => string) => {
  const key = CONDITION_TRANSLATION_KEYS[value.trim().toLowerCase()];
  return key ? t(key) : value;
};
type Props = {
  visible: boolean;
  onClose: () => void;
  onSubmit: (
    draft: AssetDraft,
    context?: AssetSaveContext,
  ) => Promise<void> | void;
  projectId?: string;
  mode?: "create" | "edit";
  initialData?: Partial<AssetDraft>;
  initialRecentKey?: string | null;
  disableAssetName?: boolean;
  firstInputRef?: RefObject<TextInput | null>;

  conditionOptions?: string[];
  autoOpenCamera?: boolean;
  assetLocations?: {
    value: string;
    source: "normalizedData" | "newAssetLocation";
  }[];

  onSaveAndNext?: (
    draft: AssetDraft,
    context?: AssetSaveContext,
  ) => Promise<void> | void;

  onSaveAndCreate?: (
    draft: AssetDraft,
    context?: AssetSaveContext,
  ) => Promise<void> | void;
};

const cleanAssetRawData = (rawData?: Record<string, any> | null) => {
  const source =
    rawData && typeof rawData === "object" && !Array.isArray(rawData)
      ? { ...rawData }
      : {};

  delete source.quantity;
  delete source.subAssetType;
  delete source.asset_location;
  delete source.customAssetType;

  return source;
};

const createEmptyImages = () => ({
  main: null,
  plate: null,
  details: null,
  odometer: null,
  brand: null,
  other: [],
  quick: [],
});

const normalizeInitialImages = (
  images: any,
  assetType?: string,
): AssetDraft["images"] => {
  const empty = createEmptyImages();

  if (!images) return empty;

  // Current API format
  if (!Array.isArray(images) && typeof images === "object") {
    return {
      main: images.main || null,
      plate: images.plate || null,
      details: images.details || null,
      odometer: images.odometer || null,
      brand: images.brand || null,
      other: Array.isArray(images.other) ? images.other.filter(Boolean) : [],
      quick: Array.isArray(images.quick) ? images.quick.filter(Boolean) : [],
    };
  }

  // Backward compatibility for old drafts that used a flat array.
  if (Array.isArray(images)) {
    const clean = images.filter(Boolean);
    const isVehicle = String(assetType || "").toLowerCase() === "vehicle";

    if (isVehicle) {
      return {
        ...empty,
        plate: clean[0] || null,
        details: clean[1] || null,
        odometer: clean[2] || null,
        other: clean.slice(3),
      };
    }

    return {
      ...empty,
      other: clean,
    };
  }

  return empty;
};

const getInitialDraft = (initialData?: Partial<AssetDraft>): AssetDraft => {
  const rawData = cleanAssetRawData(
    ((initialData as any)?.rawData || {}) as Record<string, any>,
  );

  const quantity = (initialData as any)?.quantity ?? 1;
  const initialClientCode = String(
    (initialData as any)?.client_code ??
      (initialData as any)?.normalizedData?.client_code ??
      (initialData as any)?.rawData?.client_code ??
      "",
  ).trim();

  const initialEmployer = String(
    (initialData as any)?.employer ??
      (initialData as any)?.normalizedData?.employer ??
      (initialData as any)?.rawData?.employer ??
      "",
  ).trim();

  return {
    images: normalizeInitialImages(initialData?.images, initialData?.assetType),
    name: initialData?.name || "",
    client_code: initialClientCode,
    employer: initialEmployer,
    code: initialData?.code?.trim() || undefined,
    normalizedData:
      (initialData as any)?.normalizedData &&
      typeof (initialData as any).normalizedData === "object" &&
      !Array.isArray((initialData as any).normalizedData)
        ? { ...(initialData as any).normalizedData }
        : {},

    newAssetLocation: (initialData as any)?.newAssetLocation ?? null,

    categoryId: (initialData as any)?.categoryId ?? null,

    category: (initialData as any)?.category ?? null,

    typeId: (initialData as any)?.typeId ?? null,

    type: (initialData as any)?.type ?? null,

    nameId: (initialData as any)?.nameId ?? null,
    writtenDescription: "",
    voiceNotes: initialData?.voiceNotes?.slice(0, 1) || [],
    condition: initialData?.condition || "Good",
    assetType:
      String(initialData?.assetType || "other").toLowerCase() === "vehicle"
        ? "vehicle"
        : "other",

    inspectionType:
      initialData?.inspectionType === "quick" ? "quick" : "detailed",

    brand: initialData?.brand || "",
    model: initialData?.model || "",
    manufactureYear: initialData?.manufactureYear || "",
    kilometersDriven: initialData?.kilometersDriven || "",

    isPresent: initialData?.isPresent ?? true,
    isDone: initialData?.isDone ?? true,

    notes: initialData?.notes || "",
    hasNotes: !!initialData?.notes?.trim(),

    quantity,

    rawData,
  } as any;
};
const getAssetInitials = (name?: string | null) => {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (!parts.length) {
    return "?";
  }

  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }

  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
};

export default function CreateAssetWizardModal({
  visible,
  onClose,
  onSubmit,
  mode = "create",
  initialData,
  disableAssetName = false,
  firstInputRef,
  assetLocations = [],
  conditionOptions = [],
  autoOpenCamera = false,
  projectId,
  initialRecentKey,
  onSaveAndNext,
  onSaveAndCreate,
}: Props) {
  const { t, i18n } = useTranslation();
  const isRTL = i18n.language === "ar" || i18n.dir?.() === "rtl";

  const [step, setStep] = useState(1);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>("photos");

  const [barcodeScannerOpen, setBarcodeScannerOpen] = useState(false);

  const [assetGalleryOpen, setAssetGalleryOpen] = useState(false);

  const [photoSlot, setPhotoSlot] = useState<PhotoSlot>(null);

  const [submitting, setSubmitting] = useState(false);
  const [detailsExpanded, setDetailsExpanded] = useState(false);

  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const [processingImages, setProcessingImages] = useState(false);

  const [snackbar, setSnackbar] = useState<{
    message: string;
    type: "success" | "error" | "info";
  } | null>(null);

  const snackbarTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soundObjectRef = useRef<any>(null);
  const processingImagesRef = useRef(false);
  const [playingIndex, setPlayingIndex] = useState<number | null>(null);

  const scrollRef = useRef<ScrollView>(null);
  const fieldPositions = useRef<Record<string, number>>({});

  const [previewImageUri, setPreviewImageUri] = useState<string | null>(null);

  const [nameSelection, setNameSelection] = useState<
    { start: number; end: number } | undefined
  >(undefined);

  const didAutoOpenCameraRef = useRef(false);

  const { width, height } = useWindowDimensions();

  const isSmallScreen = width < 380 || height < 700;
  const isTablet = width >= 768;

  const modalWidth = Math.min(width * 0.97, isTablet ? 900 : 650);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [isRecording, setIsRecording] = useState(false);

  const [imageLoadingMap, setImageLoadingMap] = useState<
    Record<string, boolean>
  >({});

  const [draft, setDraft] = useState<AssetDraft>(getInitialDraft(initialData));
  const [activeRecentKey, setActiveRecentKey] = useState<string | null>(
    initialRecentKey ?? null,
  );

  const [conditionModalOpen, setConditionModalOpen] = useState(false);
  const [projectEmployers, setProjectEmployers] = useState<string[]>([]);
  const [addConditionMode, setAddConditionMode] = useState(false);
  const [newConditionText, setNewConditionText] = useState("");

  const showSnackbar = (
    message: string,
    type: "success" | "error" | "info" = "info",
  ) => {
    if (snackbarTimeout.current) {
      clearTimeout(snackbarTimeout.current);
    }

    setSnackbar({ message, type });
    snackbarTimeout.current = setTimeout(() => setSnackbar(null), 1500);
  };

  useEffect(() => {
    return () => {
      if (snackbarTimeout.current) {
        clearTimeout(snackbarTimeout.current);
      }
    };
  }, []);

  useEffect(() => {
    if (visible) {
      setStep(1);
      console.log("WIZARD INITIAL BARCODE:", initialData?.code);

      setDraft(getInitialDraft(initialData));
      setActiveRecentKey(initialRecentKey ?? null);
      setNameSelection(undefined);

      setImageLoadingMap({});

      setIsRecording(false);

      setCameraMode("photos");

      setPhotoSlot(null);

      setSubmitting(false);

      setProcessingImages(false);

      processingImagesRef.current = false;

      setDetailsExpanded(false);

      didAutoOpenCameraRef.current = false;

      if (autoOpenCamera && !didAutoOpenCameraRef.current) {
        didAutoOpenCameraRef.current = true;

        setTimeout(() => {
          setCameraMode("photos");

          setCameraOpen(true);
        }, 350);
      }
    } else {
      stopVoicePlayback();
    }
  }, [visible, initialData, autoOpenCamera, initialRecentKey]);

  useEffect(() => {
    if (!visible || !projectId) {
      return;
    }

    let cancelled = false;

    const loadEmployers = async () => {
      try {
        const result = await projectContentApi.getProjectEmployers(projectId);

        if (cancelled) {
          return;
        }

        setProjectEmployers(
          Array.isArray(result?.employers) ? result.employers : [],
        );
      } catch (error) {
        console.error("[Project Employers Load Error]", error);

        if (!cancelled) {
          setProjectEmployers([]);
        }
      }
    };

    loadEmployers();

    return () => {
      cancelled = true;
    };
  }, [visible, projectId]);

  useEffect(() => {
    const keyboardShowEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";

    const keyboardHideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const showSubscription = Keyboard.addListener(
      keyboardShowEvent,
      (event) => {
        setKeyboardVisible(true);
        setKeyboardHeight(event.endCoordinates?.height || 0);
      },
    );

    const hideSubscription = Keyboard.addListener(keyboardHideEvent, () => {
      setKeyboardVisible(false);
      setKeyboardHeight(0);
    });

    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  const previewSize = useMemo(() => {
    const columns = width < 600 ? 4 : 5;
    const cardPadding = isSmallScreen ? 28 : 44;
    const gaps = (columns - 1) * 8;
    const available = modalWidth - cardPadding - gaps;

    return Math.max(70, Math.min(100, Math.floor(available / columns)));
  }, [isSmallScreen, modalWidth]);

  const otherPreviewSize = useMemo(() => {
    const columns = 4;
    const gridGap = 8;

    // modalCard horizontal padding:
    const modalHorizontalPadding = isSmallScreen ? 28 : 44;

    const availableWidth =
      modalWidth - modalHorizontalPadding - gridGap * (columns - 1);

    return Math.max(70, Math.min(100, Math.floor(availableWidth / columns)));
  }, [modalWidth, isSmallScreen]);

  const projectConditions = useMemo(() => {
    const unique = new Map<string, string>();

    DEFAULT_CONDITIONS.forEach((item) => {
      const value = String(item || "").trim();
      if (value) unique.set(value.toLowerCase(), value);
    });

    conditionOptions.forEach((item) => {
      const value = String(item || "").trim();
      if (value) unique.set(value.toLowerCase(), value);
    });

    const current = String((draft as any).condition || "").trim();
    if (current) unique.set(current.toLowerCase(), current);

    return Array.from(unique.values());
  }, [conditionOptions, (draft as any).condition]);

  const currentCategory: AssetType =
    String(draft.assetType || "").toLowerCase() === "vehicle"
      ? "vehicle"
      : "other";

  const isVehicle = currentCategory === "vehicle";

  const isQuickInspection = draft.inspectionType === "quick";

  const isVehicleAsset =
    String((draft as any).assetType || "").toLowerCase() === "vehicle" ||
    String((draft as any).assetType || "") === "Vehicle";
  const hasClientCode = !!String((draft as any).client_code || "").trim();

  const displayedBarcode = hasClientCode
    ? String((draft as any).client_code).trim()
    : draft.code || "";

  const vehicleModalMaxHeight = detailsExpanded ? height * 0.94 : height * 0.86;

  const vehicleModalMinHeight = detailsExpanded ? height * 0.9 : height * 0.56;

  const otherModalMaxHeight = detailsExpanded ? height * 0.88 : height * 0.72;

  const otherModalMinHeight = detailsExpanded ? height * 0.84 : height * 0.7;

  const modalMaxHeight = isVehicle
    ? vehicleModalMaxHeight
    : otherModalMaxHeight;

  const modalMinHeight = isVehicle
    ? vehicleModalMinHeight
    : otherModalMinHeight;

  const getShortVoiceName = () => {
    if (isRecording) return t("asset.recording");
    if (!draft.voiceNotes?.[0]) return t("asset.addVoice");
    return t("asset.playYourVoiceNote");
  };
  const setFieldPosition = (key: string) => (e: LayoutChangeEvent) => {
    fieldPositions.current[key] = e.nativeEvent.layout.y;
  };

  const scrollToField = (key: string, offset = 80) => {
    const y = fieldPositions.current[key] ?? 0;

    const scroll = () => {
      scrollRef.current?.scrollTo({
        y: Math.max(0, y - offset),
        animated: true,
      });
    };

    setTimeout(scroll, 100);
    setTimeout(scroll, 350);
  };

  const openVehiclePhotoCamera = (slot: Exclude<PhotoSlot, "brand" | null>) => {
    setPhotoSlot(slot);
    setCameraMode("photos");
    setCameraOpen(true);
  };

  const openOtherPhotoCamera = (
    slot: "main" | "details" | "brand" | "other",
  ) => {
    setPhotoSlot(slot);
    setCameraMode("photos");
    setCameraOpen(true);
  };

  const openPhotoCamera = () => {
    setPhotoSlot("other");
    setCameraMode("photos");
    setCameraOpen(true);
  };

  const openQuickPhotoCamera = () => {
    setPhotoSlot("quick");
    setCameraMode("photos");
    setCameraOpen(true);
  };

  const appendScannedTextToDescription = (scannedText: string) => {
    const cleanText = scannedText?.trim();
    if (!cleanText) return;

    setDraft((prev) => {
      const current = (prev.writtenDescription || "").trim();

      return {
        ...prev,
        writtenDescription: current ? `${current}\n${cleanText}` : cleanText,
      };
    });

    showSnackbar("Scanned text added", "success");
  };

  const getImageKey = (uri: string, index: number) => {
    return `${uri}-${index}`;
  };

  const setImageLoading = (key: string, loading: boolean) => {
    setImageLoadingMap((prev) => ({
      ...prev,
      [key]: loading,
    }));
  };

  const startRecording = async () => {
    try {
      const status = await AudioModule.requestRecordingPermissionsAsync();

      if (!status.granted) {
        showSnackbar(t("asset.microphonePermissionMessage"), "error");
        return;
      }

      await recorder.prepareToRecordAsync();
      recorder.record();
      setIsRecording(true);
    } catch {
      showSnackbar(t("asset.couldNotStartRecording"), "error");
    }
  };

  const stopRecording = async () => {
    try {
      await recorder.stop();
      setIsRecording(false);

      const uri = recorder.uri;

      if (uri) {
        await stopVoicePlayback();

        setDraft((prev) => ({
          ...prev,
          voiceNotes: [
            {
              uri,
              name: `voice_note_${Date.now()}.m4a`,
              type: "audio/m4a",
            },
          ],
        }));
      }
    } catch {
      showSnackbar(t("asset.couldNotStopRecording"), "error");
    }
  };

  const currentYear = new Date().getFullYear();

  const manufactureYears = Array.from(
    { length: currentYear - 1979 },
    (_, index) => String(currentYear - index),
  );

  const playVoiceNote = async (uri: string, index: number) => {
    try {
      const isRemote = uri.startsWith("http") || uri.startsWith("//");

      if (isRemote) {
        Alert.alert(
          t("asset.playbackNotAvailable"),
          t("asset.remoteVoicePlaybackMessage"),
        );
        return;
      }

      if (playingIndex === index && soundObjectRef.current) {
        await soundObjectRef.current.pauseAsync();
        setPlayingIndex(null);
        return;
      }

      if (soundObjectRef.current) {
        await soundObjectRef.current.unloadAsync();
      }

      const formattedUri = uri.startsWith("file://") ? uri : `file://${uri}`;

      const { sound } = await Audio.Sound.createAsync(
        { uri: formattedUri },
        { shouldPlay: true },
      );

      soundObjectRef.current = sound;
      setPlayingIndex(index);

      sound.setOnPlaybackStatusUpdate((status: any) => {
        if (status.didJustFinish) {
          setPlayingIndex(null);
        }
      });
    } catch {
      showSnackbar(t("asset.couldNotPlayVoiceNote"), "error");
    }
  };

  const stopVoicePlayback = async () => {
    try {
      if (soundObjectRef.current) {
        await soundObjectRef.current.unloadAsync();
        soundObjectRef.current = null;
      }

      setPlayingIndex(null);
    } catch (error) {
      console.error("Error stopping playback:", error);
    }
  };

  const removeVoiceNote = (index: number) => {
    setDraft((prev) => ({
      ...prev,
      voiceNotes: (prev.voiceNotes || []).filter((_, i) => i !== index),
    }));
  };

  const handleClose = async () => {
    if (isRecording) {
      try {
        await stopRecording();
      } catch (error) {
        console.error("Error stopping recording on close:", error);
      }
    }

    await stopVoicePlayback();

    setStep(1);
    setIsRecording(false);
    setCameraMode("photos");
    setPhotoSlot(null);

    Keyboard.dismiss();
    onClose();
  };

  const buildCleanDraft = (): AssetDraft | null => {
    if (!draft.name?.trim()) {
      Alert.alert(t("common.validation"), t("asset.assetNameRequired"));
      return null;
    }

    const cleanedNotes = (draft.notes || "").trim();

    const isVehicleDraft =
      String((draft as any).assetType || "").toLowerCase() === "vehicle";

    if (!isVehicleDraft) {
      const otherDraft = cleanOtherAssetDraft(draft);

      return {
        ...otherDraft,
        notes: cleanedNotes || undefined,
        hasNotes: cleanedNotes.length > 0,
      } as any;
    }

    return {
      ...draft,
      client_code: (draft as any).client_code?.trim() || null,

      employer: (draft as any).employer?.trim() || null,
      notes: cleanedNotes || undefined,
      hasNotes: cleanedNotes.length > 0,
      code: draft.code?.trim() || undefined,

      quantity: undefined,

      brand: draft.brand || undefined,
      model: draft.model || undefined,
      manufactureYear: draft.manufactureYear || undefined,
      kilometersDriven: draft.kilometersDriven || undefined,

      rawData: cleanAssetRawData((draft as any).rawData),
    } as any;
  };

  const saveDraftWithAction = async (
    action?: (
      draft: AssetDraft,
      context?: AssetSaveContext,
    ) => Promise<void> | void,

    closeAfterSave = true,
  ) => {
    if (submitting) return;
    if (processingImages) {
      showSnackbar("Please wait while the photos are being processed", "info");
      return;
    }

    if (isRecording) {
      Alert.alert(
        t("asset.recordingInProgress"),
        t("asset.stopRecordingBeforeSaving"),
        [
          {
            text: t("asset.stopRecordingAndSave"),
            onPress: async () => {
              try {
                await stopRecording();
                saveDraftWithAction(action, closeAfterSave);
              } catch {
                Alert.alert(
                  t("common.error"),
                  t("asset.couldNotStopRecording"),
                );
              }
            },
          },
          {
            text: t("common.cancel"),
            style: "cancel",
          },
        ],
      );

      return;
    }

    const cleanDraft = buildCleanDraft();

    if (!cleanDraft) return;

    setSubmitting(true);

    try {
      const saveContext: AssetSaveContext = {
        recentKey: activeRecentKey ?? undefined,
      };

      await (action
        ? action(cleanDraft, saveContext)
        : onSubmit(cleanDraft, saveContext));

      if (!closeAfterSave && mode === "create") {
        setActiveRecentKey(null);
      }
      if (closeAfterSave) {
        await handleClose();
      } else {
        setSubmitting(false);
      }
    } catch (error: any) {
      setSubmitting(false);
      Alert.alert(
        t("common.error"),
        error?.message || t("asset.failedToSaveAsset"),
      );
    }
  };

  const handleFinish = async () => {
    await saveDraftWithAction(onSubmit);
  };

  const handleFooterSave = async () => {
    if (mode === "edit") {
      await saveDraftWithAction(onSaveAndNext || onSubmit, false);

      return;
    }

    await saveDraftWithAction(onSaveAndCreate || onSubmit, false);
  };

  const saveNewCondition = () => {
    const value = newConditionText.trim();

    if (!value) {
      showSnackbar("Please enter condition", "error");
      return;
    }

    setDraft((prev) => ({
      ...prev,
      condition: value,
    }));

    setNewConditionText("");
    setAddConditionMode(false);
    setConditionModalOpen(false);
  };

  const normalizeLocalUri = (path?: string) => {
    const value = String(path || "").trim();

    if (!value) {
      return "";
    }

    if (
      value.startsWith("file://") ||
      value.startsWith("content://") ||
      value.startsWith("ph://") ||
      value.startsWith("http://") ||
      value.startsWith("https://")
    ) {
      return value;
    }

    return `file://${value}`;
  };

  const isRemoteUri = (uri: string) =>
    uri.startsWith("http://") ||
    uri.startsWith("https://") ||
    uri.startsWith("//");

  async function mapWithConcurrency<T, R>(
    items: T[],
    limit: number,
    worker: (item: T, index: number) => Promise<R>,
  ): Promise<R[]> {
    const results = new Array<R>(items.length);

    let nextIndex = 0;

    const runWorker = async () => {
      while (true) {
        const index = nextIndex++;

        if (index >= items.length) {
          return;
        }

        results[index] = await worker(items[index], index);
      }
    };

    await Promise.all(
      Array.from(
        {
          length: Math.min(limit, items.length),
        },
        () => runWorker(),
      ),
    );

    return results;
  }

  const processCapturedMedia = async (
    media: any[],
    slot: Exclude<PhotoSlot, null>,
  ): Promise<AssetMediaInput[]> => {
    const results = await mapWithConcurrency(
      media,
      2,
      async (item, index): Promise<AssetMediaInput | null> => {
        const isVideo =
          item?.mediaType === "video" ||
          String(item?.mimeType || item?.type || "").startsWith("video/");

        const originalUri = normalizeLocalUri(
          item?.uri || item?.path || item?.localUri,
        );

        if (!originalUri) {
          return null;
        }

        if (isVideo) {
          return {
            uri: originalUri,

            name:
              item?.name ||
              item?.fileName ||
              `video_${Date.now()}_${index}.mp4`,

            type: item?.mimeType || item?.type || "video/mp4",

            mimeType: item?.mimeType || item?.type || "video/mp4",

            mediaType: "video",

            duration: item?.duration,

            thumbnailUrl: item?.thumbnailUrl,
          } as AssetMediaInput;
        }

        const sourceMimeType = String(
          item?.mimeType || item?.type || "image/jpeg",
        ).toLowerCase();

        let finalUri = originalUri;

        let wasCompressed = false;

        if (!isRemoteUri(originalUri)) {
          try {
            const compressedUri = await compressAssetImage(
              originalUri,
              slot === "quick" ? "other" : slot,
              item?.width,
              item?.height,
            );

            if (compressedUri) {
              finalUri = compressedUri;

              wasCompressed = compressedUri !== originalUri;
            }
          } catch (error) {
            console.error("Image compression failed:", error);
          }
        }

        const finalMimeType = wasCompressed
          ? "image/jpeg"
          : sourceMimeType.startsWith("image/")
            ? sourceMimeType
            : "image/jpeg";

        const extension = wasCompressed
          ? "jpg"
          : finalMimeType.includes("png")
            ? "png"
            : finalMimeType.includes("heic") || finalMimeType.includes("heif")
              ? "heic"
              : "jpg";

        return {
          uri: finalUri,

          name: `photo_${Date.now()}_${index}.${extension}`,

          type: finalMimeType,

          mimeType: finalMimeType,

          mediaType: "image",

          originalUri,

          compressed: wasCompressed,
        } as AssetMediaInput;
      },
    );

    return results.filter((item): item is AssetMediaInput => Boolean(item));
  };
  const mainAssetImageUri =
    draft.images?.main?.uri || draft.images?.main?.url || null;

  const handleBarcodeScanned = (rawCode: string) => {
    if (String((draft as any).client_code || "").trim()) {
      setBarcodeScannerOpen(false);
      return;
    }

    const code = normalizeCode(rawCode);

    if (!code) {
      showSnackbar("Could not read barcode", "error");
      return;
    }

    setDraft((prev) => {
      const hadExistingCode = !!prev.code?.trim();

      setTimeout(() => {
        showSnackbar(
          hadExistingCode
            ? "Barcode replaced successfully"
            : "Barcode added successfully",
          "success",
        );
      }, 0);

      return {
        ...prev,
        code,
      };
    });

    setBarcodeScannerOpen(false);
  };

  const renderStatusRow = () =>
    mode === "edit" ? (
      <View style={styles.statusInlineRow}>
        <TouchableOpacity
          style={styles.doneInlineBtn}
          onPress={() =>
            setDraft((prev) => ({
              ...prev,
              isDone: !prev.isDone,
            }))
          }
          activeOpacity={0.75}
        >
          <View
            style={[
              styles.smallCheckbox,
              draft.isDone && styles.smallCheckboxChecked,
            ]}
          >
            {draft.isDone && <Text style={styles.smallCheckmark}>✓</Text>}
          </View>
          <Text style={styles.statusInlineText}>
            {t("asset.markAsDone") || "Mark as done"}
          </Text>
        </TouchableOpacity>

        <View style={styles.statusDivider} />

        <View style={styles.presentInlineGroup}>
          <Text style={styles.statusInlineText}>
            {t("asset.assetIsPresent") || "Asset is present"}
          </Text>

          <TouchableOpacity
            style={styles.smallRadioOption}
            onPress={() => setDraft((prev) => ({ ...prev, isPresent: true }))}
            activeOpacity={0.75}
          >
            <Ionicons
              name={draft.isPresent ? "radio-button-on" : "radio-button-off"}
              size={15}
              color={ACC}
            />
            <Text style={styles.smallRadioText}>
              {t("common.yes") || "Yes"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.smallRadioOption}
            onPress={() => setDraft((prev) => ({ ...prev, isPresent: false }))}
            activeOpacity={0.75}
          >
            <Ionicons
              name={!draft.isPresent ? "radio-button-on" : "radio-button-off"}
              size={15}
              color={ACC}
            />
            <Text style={styles.smallRadioText}>{t("common.no") || "No"}</Text>
          </TouchableOpacity>
        </View>
      </View>
    ) : null;
  const renderVoiceRow = () => (
    <View
      style={styles.recordDoneRow}
      onLayout={setFieldPosition("voiceNotes")}
    >
      <View style={styles.voiceCompactRow}>
        <TouchableOpacity
          style={[
            styles.voiceIconBtn,
            isRecording && styles.voiceRecordingBtn,
          ]}
          onPress={() => {
            Keyboard.dismiss();

            setTimeout(() => {
              scrollToField("voiceNotes", 50);

              if (isRecording) {
                stopRecording();
              } else {
                startRecording();
              }
            }, 150);
          }}
          activeOpacity={0.85}
        >
          <Ionicons
            name={isRecording ? "stop" : "mic-outline"}
            size={18}
            color="#ffffff"
          />
        </TouchableOpacity>

        {!!draft.voiceNotes?.[0] && !isRecording && (
          <TouchableOpacity
            style={[
              styles.voiceSmallAction,
              styles.voicePlayAction,
            ]}
            onPress={() => {
              const note = draft.voiceNotes?.[0];
              const uri = note?.uri || note?.url || "";
              if (!uri) return;

              playVoiceNote(uri, 0);
            }}
            activeOpacity={0.85}
          >
            <Ionicons
              name={
                playingIndex === 0
                  ? "pause-circle"
                  : "play-circle"
              }
              size={18}
              color={ACC}
            />
          </TouchableOpacity>
        )}

        <Text
          style={styles.voiceCompactText}
          numberOfLines={1}
        >
          {getShortVoiceName()}
        </Text>

        {!!draft.voiceNotes?.[0] && !isRecording && (
          <TouchableOpacity
            style={styles.voiceSmallAction}
            onPress={() => removeVoiceNote(0)}
            activeOpacity={0.85}
          >
            <Ionicons
              name="trash-outline"
              size={18}
              color="#FF4444"
            />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );

  // Quick tab shows every slot-less photo: Detailed "Other photos" + Quick photos.
  const quickPhotos = [
    ...(draft.images?.other || []).map((img, index) => ({
      img,
      index,
      source: "other" as const,
    })),
    ...(draft.images?.quick || []).map((img, index) => ({
      img,
      index,
      source: "quick" as const,
    })),
  ];

  const removeQuickImage = (source: "other" | "quick", index: number) => {
    setDraft((prev) => ({
      ...prev,
      images: {
        ...prev.images,
        [source]: (prev.images[source] || []).filter((_, i) => i !== index),
      },
    }));
  };

  const renderInspectionTabs = () => (
    <View style={styles.inspectionTabs}>
      {(["quick", "detailed"] as const).map((tab) => {
        const active = (isQuickInspection ? "quick" : "detailed") === tab;

        return (
          <TouchableOpacity
            key={tab}
            style={[styles.inspectionTab, active && styles.inspectionTabActive]}
            onPress={() => {
              Keyboard.dismiss();
              setDraft((prev) => ({ ...prev, inspectionType: tab }));
            }}
            activeOpacity={0.85}
          >
            <Text
              style={[
                styles.inspectionTabText,
                active && styles.inspectionTabTextActive,
              ]}
              numberOfLines={1}
            >
              {tab === "quick"
                ? t("asset.quickInspection")
                : t("asset.detailedInspection")}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const renderQuickInspection = () => (
    <>
      <View
        style={styles.notesInputWrap}
        onLayout={setFieldPosition("quickDescription")}
      >
        <Text style={styles.fieldLabel}>{t("asset.description")}</Text>

        <TextInput
          placeholder={t("asset.typeDescriptionHere")}
          placeholderTextColor="#767B91"
          value={draft.notes || ""}
          onChangeText={(text) => {
            setDraft((prev) => ({
              ...prev,
              notes: text,
              hasNotes: text.trim().length > 0,
            }));
          }}
          onFocus={() => {
            scrollToField("quickDescription", 20);
          }}
          style={[styles.notesTextArea, styles.quickDescriptionTextArea]}
          multiline
          textAlignVertical="top"
          returnKeyType="default"
          blurOnSubmit={false}
        />
      </View>

      <View style={styles.quickPhotosSection}>
        <Text style={styles.fieldLabel}>
          {t("asset.photos")} ({quickPhotos.length})
        </Text>

        <View style={styles.quickPhotosGrid}>
          {quickPhotos.map(({ img, index, source }) => {
            const imageUri = img.uri || img.url;
            if (!imageUri) return null;

            const imageKey = getImageKey(`${source}-${imageUri}`, index);
            const isImageLoading = imageLoadingMap[imageKey] === true;

            return (
              <View
                key={imageKey}
                style={[
                  styles.quickPhotoItem,
                  { width: otherPreviewSize, height: otherPreviewSize },
                ]}
              >
                <Image
                  source={{ uri: imageUri }}
                  style={styles.quickPhotoImage}
                  resizeMode="cover"
                  onLoadStart={() => setImageLoading(imageKey, true)}
                  onLoadEnd={() => setImageLoading(imageKey, false)}
                  onError={() => setImageLoading(imageKey, false)}
                />

                {isImageLoading && (
                  <View style={styles.quickPhotoLoader}>
                    <ActivityIndicator size="small" color="#ffffff" />
                  </View>
                )}

                <TouchableOpacity
                  style={styles.quickPhotoRemove}
                  onPress={() => removeQuickImage(source, index)}
                  activeOpacity={0.85}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <Ionicons name="close" size={12} color="#ffffff" />
                </TouchableOpacity>
              </View>
            );
          })}

          <TouchableOpacity
            style={[
              styles.quickPhotoAddTile,
              { width: otherPreviewSize, height: otherPreviewSize },
            ]}
            onPress={openQuickPhotoCamera}
            disabled={processingImages}
            activeOpacity={0.85}
          >
            <Ionicons name="add-circle-outline" size={26} color={ACC} />
          </TouchableOpacity>
        </View>
      </View>

      {renderVoiceRow()}
    </>
  );

  return (
    <>
      <Modal
        visible={visible}
        transparent
        animationType="fade"
        statusBarTranslucent
      >
          <View style={styles.overlay}>
            {/* Backdrop only: tapping outside the card dismisses the keyboard.
                It sits behind the card so it never competes with the ScrollView. */}
            <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
              <View style={StyleSheet.absoluteFill} />
            </TouchableWithoutFeedback>

            <KeyboardAvoidingView
              style={styles.keyboardWrap}
              behavior={Platform.OS === "ios" ? "padding" : undefined}
              keyboardVerticalOffset={Platform.OS === "ios" ? 10 : 0}
              enabled={Platform.OS === "ios"}
              pointerEvents="box-none"
            >
                <View
                  style={[
                    styles.modalCard,
                    {
                      width: modalWidth,

                      maxHeight: modalMaxHeight,
                      minHeight: modalMinHeight,

                      borderRadius: isSmallScreen ? 18 : 24,
                      padding: isSmallScreen ? 14 : 22,
                    },
                    !detailsExpanded && styles.modalCardCompact,
                  ]}
                >
                  <View style={styles.header}>
                    <View style={{ flex: 1 }}>
                      <View style={styles.titleRow}>
                        <Text style={styles.title}>
                          {mode === "edit"
                            ? t("asset.editAsset")
                            : t("asset.createAsset")}
                        </Text>
                        <View style={styles.assetIdentityRow}>
                          {/* Barcode */}

                          <View style={styles.assetIdentityField}>
                            {/* <Text style={styles.assetIdentityLabel}>
                              Barcode
                            </Text> */}

                            <View style={styles.assetCodeRow}>
                              <TextInput
                                value={displayedBarcode}
                                onChangeText={(text) => {
                                  if (hasClientCode) {
                                    return;
                                  }

                                  setDraft((prev) => ({
                                    ...prev,
                                    code: text,
                                  }));
                                }}
                                editable={!hasClientCode}
                                placeholder={t("scanner.modes.barcode")}
                                placeholderTextColor="#767B91"
                                style={[
                                  styles.assetCodeInput,
                                  hasClientCode &&
                                    styles.assetCodeInputDisabled,
                                ]}
                                returnKeyType="done"
                                autoCapitalize="none"
                                autoCorrect={false}
                              />
                              <TouchableOpacity
                                style={[
                                  styles.assetCodeScanBtn,
                                  hasClientCode &&
                                    styles.assetCodeScanBtnDisabled,
                                ]}
                                onPress={() => {
                                  if (hasClientCode) {
                                    return;
                                  }

                                  Keyboard.dismiss();
                                  setBarcodeScannerOpen(true);
                                }}
                                activeOpacity={0.85}
                                disabled={hasClientCode}
                              >
                                <Ionicons
                                  name="barcode-outline"
                                  size={17}
                                  color="#ffffff"
                                />
                              </TouchableOpacity>
                            </View>
                          </View>

                          {/* Client Code */}

                          {/* <View style={styles.clientCodeField}> */}
                          {/* <Text style={styles.assetIdentityLabel}>
                              Client Code
                            </Text> */}

                          {/* <View style={styles.clientCodeDisplay}>
                              <Text
                                style={styles.clientCodeText}
                                numberOfLines={1}
                              >
                                {(draft as any).client_code || "—"}
                              </Text>
                            </View>
                          </View> */}
                        </View>

                        {/* <View style={styles.categoryBadge}>
                          <Text
                            style={styles.categoryBadgeText}
                            numberOfLines={1}
                          >
                            {displayCategory}
                          </Text>
                        </View> */}
                      </View>
                    </View>

                    <TouchableOpacity
                      onPress={handleClose}
                      style={styles.closeBtn}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.closeText}>✕</Text>
                    </TouchableOpacity>
                  </View>

                  {renderInspectionTabs()}

                  <ScrollView
                    ref={scrollRef}
                    style={styles.scrollView}
                    contentContainerStyle={[
                      styles.scrollContent,
                      {
                        paddingBottom: keyboardVisible
                          ? Math.max(180, keyboardHeight * 0.65)
                          : 90,
                      },
                    ]}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    keyboardDismissMode="interactive"
                    nestedScrollEnabled
                    automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
                  >
                    {isQuickInspection ? (
                      <>
                        {renderQuickInspection()}
                        {mode === "edit" && renderStatusRow()}
                      </>
                    ) : (
                    <>
                      <View style={styles.topQuickRow}>
                        <View
                          style={{ flex: 1 }}
                          onLayout={setFieldPosition("name")}
                        >
                          <Text style={styles.fieldLabel}>
                            {t("asset.assetName")}
                          </Text>

                          {isVehicleAsset ? (
                            <View style={styles.assetNameInputWrap}>
                              <TextInput
                                ref={firstInputRef}
                                placeholder={t("asset.assetName")}
                                placeholderTextColor="#767B91"
                                value={draft.name}
                                selection={nameSelection}
                                onFocus={() => {
                                  const length = String(
                                    draft.name || "",
                                  ).length;

                                  if (length > 0) {
                                    setNameSelection({
                                      start: 0,
                                      end: length,
                                    });
                                  }

                                  scrollToField("name");
                                }}
                                onChangeText={(text) => {
                                  // Once typing begins, stop controlling selection.
                                  setNameSelection(undefined);

                                  setDraft((prev) => ({
                                    ...prev,
                                    name: text,
                                  }));
                                }}
                                onSelectionChange={() => {
                                  if (nameSelection) {
                                    setNameSelection(undefined);
                                  }
                                }}
                                editable
                                style={[
                                  styles.input,
                                  styles.compactInput,
                                  styles.assetNameInputWithClear,
                                  disableAssetName && styles.inputDisabled,
                                ]}
                                returnKeyType="done"
                              />

                              {!!draft.name?.trim() && !disableAssetName && (
                                <TouchableOpacity
                                  style={styles.assetNameClearBtn}
                                  onPress={() => {
                                    setDraft((prev) => ({
                                      ...prev,
                                      name: "",
                                    }));
                                  }}
                                >
                                  <Ionicons
                                    name="close-circle"
                                    size={25}
                                    color={MUTED}
                                  />
                                </TouchableOpacity>
                              )}
                            </View>
                          ) : (
                            <View style={styles.assetSelectedRow}>
                              {/* Main image / initials */}

                              {mainAssetImageUri ? (
                                <Image
                                  source={{ uri: mainAssetImageUri }}
                                  style={styles.assetSelectedAvatar}
                                  resizeMode="cover"
                                />
                              ) : (
                                <View
                                  style={[
                                    styles.assetSelectedAvatar,
                                    styles.assetSelectedAvatarFallback,
                                  ]}
                                >
                                  <Text style={styles.assetSelectedInitials}>
                                    {getAssetInitials(draft.name)}
                                  </Text>
                                </View>
                              )}

                              {/* Editable Name */}

                              <View style={styles.assetSelectedBody}>
                                <TextInput
                                  ref={firstInputRef}
                                  value={draft.name}
                                  selection={nameSelection}
                                  onFocus={() => {
                                    const length = String(
                                      draft.name || "",
                                    ).length;

                                    if (length > 0) {
                                      setNameSelection({
                                        start: 0,
                                        end: length,
                                      });
                                    }

                                    scrollToField("name");
                                  }}
                                  onChangeText={(text) => {
                                    setNameSelection(undefined);

                                    setDraft((prev) => ({
                                      ...prev,
                                      name: text,
                                    }));
                                  }}
                                  onSelectionChange={() => {
                                    if (nameSelection) {
                                      setNameSelection(undefined);
                                    }
                                  }}
                                  style={styles.assetSelectedNameInput}
                                  placeholder="Asset name"
                                  placeholderTextColor={MUTED}
                                  returnKeyType="done"
                                />

                                <Text
                                  style={styles.assetSelectedMeta}
                                  numberOfLines={1}
                                >
                                  {(draft as any).type || "Type"}

                                  {(draft as any).category
                                    ? ` • ${(draft as any).category}`
                                    : ""}
                                </Text>
                              </View>

                              {/* Re-open Asset Gallery */}

                              <TouchableOpacity
                                style={styles.assetGalleryDropdownBtn}
                                onPress={() => {
                                  Keyboard.dismiss();
                                  setAssetGalleryOpen(true);
                                }}
                                activeOpacity={0.85}
                              >
                                <Ionicons
                                  name="chevron-down"
                                  size={18}
                                  color={ACC}
                                />
                              </TouchableOpacity>
                            </View>
                          )}
                        </View>
                      </View>

                      {!isVehicleAsset && (
                        <OtherAssetForm
                          draft={draft}
                          setDraft={setDraft}
                          detailsExpanded={detailsExpanded}
                          employers={projectEmployers}
                          setDetailsExpanded={setDetailsExpanded}
                          assetLocations={assetLocations}
                          showSnackbar={showSnackbar}
                          previewSize={otherPreviewSize}
                          imageLoadingMap={imageLoadingMap}
                          setImageLoading={setImageLoading}
                          height={height}
                          openOtherPhotoCamera={openOtherPhotoCamera}
                          onPreviewImage={setPreviewImageUri}
                          // renderBeforeDetailsButton={renderStatusRow}
                        />
                      )}

                      {isVehicle && (
                        <VehicleAssetForm
                          draft={draft}
                          setDraft={setDraft}
                          detailsExpanded={detailsExpanded}
                          previewSize={previewSize}
                          setDetailsExpanded={setDetailsExpanded}
                          imageLoadingMap={imageLoadingMap}
                          setImageLoading={setImageLoading}
                          manufactureYears={manufactureYears}
                          height={height}
                          openVehiclePhotoCamera={openVehiclePhotoCamera}
                          onPreviewImage={setPreviewImageUri}
                          // renderBeforeDetailsButton={renderStatusRow}
                          // t={t}
                        />
                      )}
                      {mode === "edit" && renderStatusRow()}

                      {/* {mode === "edit" && (
                        <View style={styles.statusInlineRow}>
                          <TouchableOpacity
                            style={styles.doneInlineBtn}
                            onPress={() =>
                              setDraft((prev) => ({
                                ...prev,
                                isDone: !prev.isDone,
                              }))
                            }
                            activeOpacity={0.75}
                          >
                            <View
                              style={[
                                styles.smallCheckbox,
                                draft.isDone && styles.smallCheckboxChecked,
                              ]}
                            >
                              {draft.isDone && (
                                <Text style={styles.smallCheckmark}>✓</Text>
                              )}
                            </View>

                            <Text style={styles.statusInlineText}>
                              {t("asset.markAsDone") || "Mark as done"}
                            </Text>
                          </TouchableOpacity>

                          <View style={styles.statusDivider} />

                          <View style={styles.presentInlineGroup}>
                            <Text style={styles.statusInlineText}>
                              {t("asset.assetIsPresent") || "Asset is present"}
                            </Text>

                            <TouchableOpacity
                              style={styles.smallRadioOption}
                              onPress={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  isPresent: true,
                                }))
                              }
                              activeOpacity={0.75}
                            >
                              <Ionicons
                                name={
                                  draft.isPresent
                                    ? "radio-button-on"
                                    : "radio-button-off"
                                }
                                size={15}
                                color={ACC}
                              />
                              <Text style={styles.smallRadioText}>
                                {t("common.yes") || "Yes"}
                              </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={styles.smallRadioOption}
                              onPress={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  isPresent: false,
                                }))
                              }
                              activeOpacity={0.75}
                            >
                              <Ionicons
                                name={
                                  !draft.isPresent
                                    ? "radio-button-on"
                                    : "radio-button-off"
                                }
                                size={15}
                                color={ACC}
                              />
                              <Text style={styles.smallRadioText}>
                                {t("common.no") || "No"}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      )} */}

                      {detailsExpanded && (
                        <>
                          <View style={styles.conditionBoxFull}>
                            <Text style={styles.fieldLabel}>
                              {t("asset.condition")}
                            </Text>

                            <TouchableOpacity
                              style={styles.conditionSelectInput}
                              onPress={() => {
                                setConditionModalOpen(true);
                                setAddConditionMode(false);
                                setNewConditionText("");
                                Keyboard.dismiss();
                              }}
                              activeOpacity={0.85}
                            >
                              <Text
                                style={[
                                  styles.conditionSelectText,
                                  !draft.condition &&
                                    styles.vehicleDropdownPlaceholder,
                                ]}
                                numberOfLines={1}
                              >
                                {draft.condition
                                  ? translateCondition(draft.condition, t)
                                  : t("asset.chooseCondition")}
                              </Text>

                              <Ionicons
                                name="chevron-down"
                                size={16}
                                color={TEXT}
                              />
                            </TouchableOpacity>
                          </View>

                          <View
                            style={styles.notesInputWrap}
                            onLayout={setFieldPosition("notes")}
                          >
                            <Text style={styles.fieldLabel}>
                              {t("projectScreen.stats.notes")}
                            </Text>

                            <TextInput
                              placeholder={t("asset.typeNotesHere")}
                              placeholderTextColor="#767B91"
                              value={draft.notes || ""}
                              onChangeText={(text) => {
                                const hasNotes = text.trim().length > 0;

                                setDraft((prev) => ({
                                  ...prev,
                                  notes: text,
                                  hasNotes,
                                }));
                              }}
                              onFocus={() => {
                                scrollToField("notes", 20);
                              }}
                              style={styles.notesTextArea}
                              multiline
                              textAlignVertical="top"
                              returnKeyType="default"
                              blurOnSubmit={false}
                            />
                          </View>

                          {renderVoiceRow()}
                        </>
                      )}
                    </>
                    )}
                  </ScrollView>
                  {!keyboardVisible && (
                    <View style={styles.footer}>
                      {(!isVehicle || isQuickInspection) && (
                        <TouchableOpacity
                          style={[
                            styles.footerIconBtn,
                            processingImages && { opacity: 0.6 },
                          ]}
                          onPress={
                            isQuickInspection
                              ? openQuickPhotoCamera
                              : openPhotoCamera
                          }
                          activeOpacity={0.85}
                          disabled={processingImages}
                        >
                          <MaterialIcons
                            name="photo-camera"
                            size={18}
                            color="#fff"
                          />

                          <Text style={styles.footerIconBtnText}>
                            {t("asset.openCamera")}
                          </Text>
                        </TouchableOpacity>
                      )}

                      <TouchableOpacity
                        style={[
                          styles.primaryBtn,
                          styles.finishBtn,
                          (submitting || processingImages) && {
                            opacity: 0.6,
                          },
                        ]}
                        onPress={handleFinish}
                        disabled={submitting || processingImages}
                      >
                        <Text style={styles.primaryText}>
                          {processingImages
                            ? t("asset.processingPhotos")
                            : submitting
                              ? t("asset.saving") || "Saving..."
                              : mode === "edit"
                                ? t("asset.saveChanges")
                                : t("asset.finish")}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[
                          styles.primaryBtn,
                          styles.finishBtn,
                          (submitting || processingImages) && {
                            opacity: 0.6,
                          },
                        ]}
                        onPress={handleFooterSave}
                        disabled={submitting || processingImages}
                      >
                        <Text style={styles.primaryText}>
                          {processingImages
                            ? t("asset.processingPhotos")
                            : submitting
                              ? t("asset.saving")
                              : mode === "edit"
                                ? t("asset.saveAndNext")
                                : t("asset.saveAndNewAsset")}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                  {processingImages && (
                    <View style={styles.processingOverlay}>
                      <View style={styles.processingBox}>
                        <ActivityIndicator size="large" color={ACC} />

                        <Text style={styles.processingText}>
                          {t("asset.optimizing")}
                        </Text>
                      </View>
                    </View>
                  )}
                </View>
            </KeyboardAvoidingView>

            {snackbar && (
              <View style={styles.snackbarModalOverlay} pointerEvents="none">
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
              </View>
            )}
          </View>
      </Modal>

      <Modal
        visible={conditionModalOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          setConditionModalOpen(false);
          setAddConditionMode(false);
          setNewConditionText("");
        }}
      >
        <TouchableWithoutFeedback
          onPress={() => {
            setConditionModalOpen(false);
            setAddConditionMode(false);
            setNewConditionText("");
          }}
        >
          <View style={styles.vehicleSelectOverlay}>
            <TouchableWithoutFeedback onPress={() => {}}>
              <View style={styles.conditionModalCard}>
                <View style={styles.vehicleSelectHeader}>
                  <Text style={styles.vehicleSelectTitle}>
                    {t("asset.addACondition")}
                  </Text>

                  <TouchableOpacity
                    onPress={() => {
                      setConditionModalOpen(false);
                      setAddConditionMode(false);
                      setNewConditionText("");
                    }}
                    style={styles.vehicleSelectCloseBtn}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="close" size={18} color="#2b2b2d" />
                  </TouchableOpacity>
                </View>

                <ScrollView
                  style={styles.vehicleSelectScroll}
                  contentContainerStyle={styles.vehicleSelectScrollContent}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator
                >
                  {!addConditionMode ? (
                    <TouchableOpacity
                      style={styles.conditionAddRow}
                      onPress={() => {
                        setAddConditionMode(true);
                        setNewConditionText("");
                      }}
                      activeOpacity={0.85}
                    >
                      <Ionicons
                        name="add-circle-outline"
                        size={18}
                        color={ACC}
                      />
                      <Text style={styles.conditionAddRowText}>
                        {t("asset.addACondition")}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <View style={styles.conditionInputRow}>
                      <TextInput
                        value={newConditionText}
                        onChangeText={setNewConditionText}
                        placeholder={t("asset.conditionExample")}
                        placeholderTextColor="#767B91"
                        style={styles.conditionInput}
                        autoFocus
                        returnKeyType="done"
                        onSubmitEditing={saveNewCondition}
                      />

                      <TouchableOpacity
                        style={styles.conditionTickBtn}
                        onPress={saveNewCondition}
                        activeOpacity={0.85}
                      >
                        <Ionicons name="checkmark" size={19} color="#ffffff" />
                      </TouchableOpacity>
                    </View>
                  )}

                  {projectConditions.map((condition) => {
                    const safeCondition = String(condition || "").trim();
                    const isSelected =
                      String(draft.condition || "")
                        .trim()
                        .toLowerCase() === safeCondition.toLowerCase();

                    return (
                      <TouchableOpacity
                        key={safeCondition}
                        style={[
                          styles.conditionOptionRow,
                          isSelected && styles.conditionOptionRowSelected,
                        ]}
                        onPress={() => {
                          setDraft((prev) => ({
                            ...prev,
                            condition: safeCondition,
                          }));
                          setConditionModalOpen(false);
                          setAddConditionMode(false);
                          setNewConditionText("");
                        }}
                        activeOpacity={0.85}
                      >
                        <Text
                          style={[
                            styles.conditionOptionText,
                            isSelected && styles.conditionOptionTextSelected,
                          ]}
                        >
                          {translateCondition(safeCondition, t)}
                        </Text>
                        {isSelected && (
                          <Ionicons name="checkmark" size={18} color={ACC} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      <AssetGalleryScreen
        visible={assetGalleryOpen}
        projectId={projectId}
        onClose={() => setAssetGalleryOpen(false)}
        onPickAsset={(selection: PickedAssetCategory) => {
          setActiveRecentKey(selection.recentKey ?? null);
          setDraft(
            (prev) =>
              ({
                ...prev,

                assetType: "other",

                categoryId: selection.categoryId,
                category: selection.category,

                typeId: selection.typeId,
                type: selection.type,

                nameId: selection.nameId,

                name: selection.name,

                rawData: cleanAssetRawData((prev as any).rawData),
              }) as AssetDraft,
          );

          setAssetGalleryOpen(false);
        }}
      />

      <AssetCameraModal
        visible={cameraOpen}
        mode={cameraMode}
        singleCapture={
          cameraMode === "photos" &&
          photoSlot !== "other" &&
          photoSlot !== "quick" &&
          photoSlot !== null
        }
        onClose={() => {
          if (processingImagesRef.current) return;

          setCameraOpen(false);
          setPhotoSlot(null);
        }}
        onDone={async (media: any[]) => {
          if (cameraMode !== "photos") {
            return;
          }

          if (!Array.isArray(media) || media.length === 0) {
            setCameraOpen(false);
            setPhotoSlot(null);
            return;
          }

          const slot: Exclude<PhotoSlot, null> = photoSlot || "other";

          processingImagesRef.current = true;
          setProcessingImages(true);

          try {
            const mapped = await processCapturedMedia(media, slot);

            if (!mapped.length) {
              showSnackbar(t("asset.noValidPhotosCaptured"), "error");
              return;
            }

            setDraft((prev): AssetDraft => {
              if (slot === "quick") {
                return {
                  ...prev,
                  images: {
                    ...prev.images,
                    quick: [...(prev.images.quick || []), ...mapped],
                  },
                };
              }

              if (slot === "other") {
                return {
                  ...prev,
                  images: {
                    ...prev.images,
                    other: [...(prev.images.other || []), ...mapped],
                  },
                };
              }

              return {
                ...prev,
                images: {
                  ...prev.images,

                  // Plate/details/odometer/brand accept one image.
                  [slot]: mapped[mapped.length - 1],
                },
              };
            });

            showSnackbar(
              mapped.length === 1
                ? t("asset.photoProcessedSuccessfully")
                : t("asset.photosProcessedSuccessfully", {
                    count: mapped.length,
                  }),
              "success",
            );
          } catch (error) {
            console.error("Failed to process captured media:", error);

            showSnackbar(t("asset.couldNotProcessCapturedPhotos"), "error");
          } finally {
            processingImagesRef.current = false;
            setProcessingImages(false);
            setPhotoSlot(null);
            setCameraOpen(false);
          }
        }}
        onScanText={(text: string) => {
          if (cameraMode !== "scan") return;

          appendScannedTextToDescription(text);
          setCameraOpen(false);
        }}
      />

      <CodeScannerModal
        visible={barcodeScannerOpen}
        loading={false}
        onClose={() => {
          setBarcodeScannerOpen(false);
        }}
        onDetected={handleBarcodeScanned}
      />
    </>
  );
}

const ACC = "#2A324B";
const SURFACE = "#E1E5EE";
const BORDER = "#C7CCDB";
const TEXT = "#2A324B";
const MUTED = "#767B91";
const SOFT = "#F7C59F";

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(42,50,75,0.55)",
    paddingHorizontal: 5,
    paddingVertical: 1,
    justifyContent: "center",
    alignItems: "center",
  },

  keyboardWrap: {
    width: "100%",
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },

  modalCard: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 24,
    padding: 5,
    alignSelf: "center",
    flexShrink: 1,
    overflow: "visible",
  },
  scrollView: {
    flex: 1,
    width: "100%",
  },

  assetSelectedRow: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 7,
    marginBottom: 5,
  },

  assetSelectedAvatar: {
    width: 42,
    height: 42,
    borderRadius: 11,
    marginRight: 9,
    backgroundColor: SURFACE,
  },

  assetSelectedAvatarFallback: {
    backgroundColor: ACC,
    alignItems: "center",
    justifyContent: "center",
  },

  assetSelectedInitials: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "900",
  },

  assetSelectedBody: {
    flex: 1,
    minWidth: 0,
  },

  assetSelectedNameInput: {
    height: 25,
    paddingHorizontal: 0,
    paddingVertical: 0,
    color: TEXT,
    fontSize: 11,
    fontWeight: "800",
  },

  assetSelectedMeta: {
    color: MUTED,
    fontSize: 8,
    lineHeight: 11,
    fontWeight: "600",
    marginTop: 1,
  },

  assetGalleryDropdownBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: SURFACE,
    marginLeft: 6,
  },

  scrollContent: {
    paddingBottom: 100,
    flexGrow: 1,
  },

  assetNameInputWrap: {
    position: "relative",
    justifyContent: "center",
  },

  assetNameInputWithClear: {
    paddingRight: 30,
  },

  assetNameClearBtn: {
    position: "absolute",
    right: 5,
    top: 5,
    bottom: 10,
    width: 35,
    alignItems: "center",
    justifyContent: "center",
  },

  vehicleSelectOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.18)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },

  vehicleSelectHeader: {
    minHeight: 48,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(42,50,75,0.08)",
  },

  vehicleSelectTitle: {
    color: TEXT,
    fontSize: 15,
    fontWeight: "800",
  },

  vehicleSelectCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F3F4F6",
  },

  vehicleSelectScroll: {
    width: "100%",
  },

  vehicleSelectScrollContent: {
    paddingVertical: 4,
  },

  addDetailsBtn: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 7,
    marginTop: 4,
    marginBottom: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "rgba(247,197,159,0.55)",
    borderWidth: 1,
    borderColor: SOFT,
  },

  addDetailsText: {
    color: TEXT,
    fontSize: 12,
    fontWeight: "800",
  },

  assetCodeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },

  assetIdentityRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 7,
  },

  assetIdentityField: {
    flexShrink: 0,
  },

  clientCodeField: {
    width: 92,
  },

  assetIdentityLabel: {
    color: MUTED,
    fontSize: 8,
    fontWeight: "600",
    marginBottom: 2,
  },

  clientCodeDisplay: {
    minHeight: 34,
    justifyContent: "center",
    paddingHorizontal: 6,
  },

  clientCodeText: {
    color: TEXT,
    fontSize: 10,
    fontWeight: "700",
  },

  assetCodeInput: {
    width: 92,
    height: 34,
    paddingHorizontal: 8,
    paddingVertical: 0,
    fontSize: 10,
    fontWeight: "700",
    color: TEXT,
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 8,
  },
  assetCodeInputDisabled: {
    opacity: 0.65,
  },

  assetCodeScanBtnDisabled: {
    opacity: 0.45,
  },
  assetCodeScanBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: ACC,
    alignItems: "center",
    justifyContent: "center",
  },

  conditionBoxFull: {
    marginBottom: 8,
  },

  modalCardCompact: {
    alignSelf: "center",
  },

  previewImageLoading: {
    opacity: 0.35,
  },

  snackbarModalOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    zIndex: 9999,
    elevation: 9999,
  },

  snackbar: {
    position: "absolute",
    top: Platform.OS === "ios" ? 60 : 30,
    left: 16,
    right: 16,
    minHeight: 30,
    justifyContent: "center",
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    zIndex: 9999,
    elevation: 9999,
  },

  snackbarText: {
    color: "#fff",
    fontSize: 12,
    fontWeight: "500",
    textAlign: "center",
  },

  snackbarSuccess: {
    backgroundColor: ACC,
  },

  snackbarError: {
    backgroundColor: "#FF6B6B",
  },

  snackbarInfo: {
    backgroundColor: MUTED,
  },

  inspectionTabs: {
    flexDirection: "row",
    backgroundColor: SURFACE,
    borderRadius: 12,
    padding: 3,
    marginTop: 6,
    marginBottom: 8,
    gap: 4,
  },

  inspectionTab: {
    flex: 1,
    minHeight: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },

  inspectionTabActive: {
    backgroundColor: ACC,
  },

  inspectionTabText: {
    color: TEXT,
    fontSize: 12,
    fontWeight: "700",
  },

  inspectionTabTextActive: {
    color: "#ffffff",
  },

  quickDescriptionTextArea: {
    minHeight: 90,
    maxHeight: 160,
  },

  quickPhotosSection: {
    marginBottom: 10,
  },

  quickPhotosGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 4,
  },

  quickPhotoItem: {
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: SURFACE,
  },

  quickPhotoImage: {
    width: "100%",
    height: "100%",
  },

  quickPhotoLoader: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(42, 50, 75, 0.35)",
  },

  quickPhotoRemove: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "rgba(255, 68, 68, 0.92)",
    alignItems: "center",
    justifyContent: "center",
  },

  quickPhotoAddTile: {
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: BORDER,
    backgroundColor: SURFACE,
    alignItems: "center",
    justifyContent: "center",
  },

  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 2,
    gap: 8,
    // backgroundColor: "red",
  },

  title: {
    color: TEXT,
    fontSize: 15,
    fontWeight: "500",
  },

  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 12,
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
  },

  processingOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
    elevation: 1000,
    backgroundColor: "rgba(255,255,255,0.78)",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
  },

  processingBox: {
    minWidth: 180,
    paddingHorizontal: 20,
    paddingVertical: 18,
    borderRadius: 16,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: BORDER,
    alignItems: "center",
    gap: 10,
    elevation: 8,
  },

  processingText: {
    color: TEXT,
    fontSize: 12,
    fontWeight: "700",
  },

  vehicleDropdownPlaceholder: {
    color: "#767B91",
    fontWeight: "500",
  },

  notesInputWrap: {
    marginBottom: 8,
  },

  notesTextArea: {
    minHeight: 54,
    maxHeight: 80,
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: TEXT,
    fontSize: 12,
    fontWeight: "600",
  },

  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 0,
  },

  categoryBadge: {
    backgroundColor: SOFT,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: BORDER,
  },

  categoryBadgeText: {
    color: TEXT,
    fontSize: 8,
    fontWeight: "300",
  },

  voiceCompactRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginBottom: 5,
  },

  imageLoaderOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(42,50,75,0.35)",
    zIndex: 5,
  },

  voiceIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 17,
    backgroundColor: ACC,
    alignItems: "center",
    justifyContent: "center",
  },

  voiceRecordingBtn: {
    backgroundColor: "#FF4444",
  },

  voiceCompactText: {
    flex: 1,
    color: TEXT,
    fontSize: 12,
    fontWeight: "600",
  },

  voiceSmallAction: {
    width: 30,
    height: 30,
    borderRadius: 17,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: BORDER,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 15,
  },

  voicePlayAction: {
    marginLeft: 40,
  },

  compactInput: {
    minHeight: 40,
    paddingVertical: 8,
    marginBottom: 8,
  },

  topQuickRow: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-start",
  },

  recordDoneRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    marginBottom: 8,
  },

  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    width: "100%",
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: BORDER,
  },

  footerIconBtn: {
    flex: 0.9,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: ACC,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },

  finishBtn: {
    flex: 1.3,
    minHeight: 44,
    paddingHorizontal: 8,
  },

  footerIconBtnText: {
    color: "#ffffff",
    fontSize: 9,
    fontWeight: "700",
    marginTop: 2,
    textAlign: "center",
  },

  statusInlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 7,
    marginBottom: 8,
  },

  doneInlineBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    flexShrink: 0,
  },

  presentInlineGroup: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 5,
  },

  statusInlineText: {
    color: TEXT,
    fontSize: 10,
    fontWeight: "700",
  },

  smallCheckbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: ACC,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ffffff",
  },

  smallCheckboxChecked: {
    backgroundColor: ACC,
  },

  smallCheckmark: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "900",
    lineHeight: 18,
  },

  smallRadioOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },

  smallRadioText: {
    color: TEXT,
    fontSize: 10,
    fontWeight: "700",
  },

  statusDivider: {
    width: 1,
    height: 18,
    backgroundColor: BORDER,
  },

  closeText: {
    color: TEXT,
    fontSize: 12,
    fontWeight: "700",
  },

  input: {
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 10,
    color: TEXT,
    marginBottom: 8,
    fontSize: 11,
  },

  inputDisabled: {
    opacity: 0.55,
  },

  previewGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 6,
  },

  previewItem: {
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: SURFACE,
    position: "relative",
  },

  previewImage: {
    width: "100%",
    height: "100%",
  },

  removeBadge: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "rgba(42,50,75,0.75)",
    alignItems: "center",
    justifyContent: "center",
  },

  removeBadgeText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "700",
  },

  primaryBtn: {
    backgroundColor: ACC,
    minHeight: 40,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },

  primaryText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "500",
  },

  helper: {
    color: MUTED,
    marginTop: 8,
    fontSize: 12,
  },

  fieldLabel: {
    color: MUTED,
    fontSize: 10,
    marginBottom: 2,
    fontWeight: "500",
  },

  conditionSelectInput: {
    minHeight: 40,
    borderRadius: 14,
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },

  conditionSelectText: {
    flex: 1,
    color: TEXT,
    fontSize: 13,
    fontWeight: "700",
    marginRight: 8,
  },

  conditionModalCard: {
    width: "100%",
    maxWidth: 380,
    maxHeight: "68%",
    backgroundColor: "#ffffff",
    borderRadius: 18,
    overflow: "hidden",
    elevation: 20,
    shadowColor: "#000",
    shadowOpacity: 0.16,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },

  conditionAddRow: {
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#EEF2F7",
    backgroundColor: "rgba(247,197,159,0.25)",
  },

  conditionAddRowText: {
    color: TEXT,
    fontSize: 13,
    fontWeight: "800",
  },

  conditionInputRow: {
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#EEF2F7",
    backgroundColor: "rgba(247,197,159,0.25)",
  },

  conditionInput: {
    flex: 1,
    minHeight: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: "#ffffff",
    paddingHorizontal: 10,
    color: TEXT,
    fontSize: 13,
    fontWeight: "700",
  },

  conditionTickBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: ACC,
    alignItems: "center",
    justifyContent: "center",
  },

  conditionOptionRow: {
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderBottomColor: "#EEF2F7",
  },

  conditionOptionRowSelected: {
    backgroundColor: "rgba(42,50,75,0.06)",
  },

  conditionOptionText: {
    flex: 1,
    color: TEXT,
    fontSize: 13,
    fontWeight: "700",
  },

  conditionOptionTextSelected: {
    fontWeight: "900",
  },
});
