import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import { useForm } from "@tanstack/react-form";
import EyeIcon from "lucide-react-native/icons/eye";
import EyeOffIcon from "lucide-react-native/icons/eye-off";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Uniwind } from "uniwind";
import * as z from "zod";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import FieldError, {
  handleFieldBlur,
  showFieldError,
} from "@/components/forms/FieldError";
import UrlInputField from "@/components/forms/UrlInputField";
import SelectBottomSheet from "@/components/SelectBottomSheet";
import SelectFieldRow from "@/components/SelectFieldRow";
import ConfirmActionDialog from "@/components/settings/ConfirmActionDialog";
import SettingsNotice from "@/components/settings/SettingsNotice";
import SettingsScreenScaffold from "@/components/settings/SettingsScreenScaffold";
import { Badge, BadgeText } from "@/components/ui/badge";
import { Box } from "@/components/ui/box";
import { FormControl } from "@/components/ui/form-control";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField, InputSlot } from "@/components/ui/input";
import { Pressable } from "@/components/ui/pressable";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useSettingsToast } from "@/hooks/useSettingsToast";
import { isNetworkNoise } from "@/services/errorReporting";
import {
  connectGpodder,
  connectNextcloud,
  disconnectGpodderSync,
  type GpodderAccount,
  signInGpodderAccount,
} from "@/services/gpodderSync/account";
import {
  GpodderAuthError,
  GpodderNotFoundError,
} from "@/services/gpodderSync/http";
import { syncGpodderNow } from "@/services/gpodderSync/sync";
import useGpodderSync, { type GpodderProvider } from "@/stores/gpodderSync";
import { formatDistanceToNow } from "@/utils/date";
import { cn } from "@/utils/tailwind";

const gpodderSchema = z.object({
  serverUrl: z.string().trim(),
  username: z.string().trim().min(1),
  password: z.string().min(1),
});

const nextcloudSchema = z.object({
  serverUrl: z.string().trim().min(1),
});

const PROVIDERS: GpodderProvider[] = ["nextcloud", "gpodder"];

function hostOf(url: string): string {
  return url.replace(/^https?:\/\//i, "");
}

export default function GpodderSyncSettingsScreen() {
  const { t } = useTranslation();
  const { showSuccessToast, showErrorToast } = useSettingsToast();
  const [primary50, white] = Uniwind.getCSSVariable([
    "--color-primary-50",
    "--color-white",
  ]) as string[];
  const storedProvider = useGpodderSync((s) => s.provider);
  const storedServerUrl = useGpodderSync((s) => s.serverUrl);
  const storedUsername = useGpodderSync((s) => s.username);
  const isConnected = useGpodderSync((s) => s.isConnected);
  const lastSyncAt = useGpodderSync((s) => s.lastSyncAt);
  const lastSyncError = useGpodderSync((s) => s.lastSyncError);
  const [provider, setProvider] = useState<GpodderProvider>(
    storedProvider ?? "nextcloud",
  );
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const providerSheetRef = useRef<BottomSheetModal>(null);
  const deviceSheetRef = useRef<BottomSheetModal>(null);
  const [pendingAccount, setPendingAccount] = useState<GpodderAccount | null>(
    null,
  );
  const sessionExpired = !isConnected && lastSyncError === "auth";

  const showConnectError = (error: unknown) => {
    showErrorToast(
      error instanceof GpodderAuthError
        ? t("app.settings.integrations.gpodder.invalidCredentials")
        : error instanceof GpodderNotFoundError
          ? provider === "nextcloud"
            ? t("app.settings.integrations.gpodder.nextcloudAppMissing")
            : t("app.settings.integrations.gpodder.notFound")
          : isNetworkNoise(error)
            ? t("app.settings.integrations.gpodder.notFound")
            : t("app.settings.integrations.gpodder.connectionFailed"),
    );
  };

  const gpodderForm = useForm({
    defaultValues: {
      serverUrl: storedProvider === "gpodder" ? storedServerUrl : "",
      username: storedProvider === "gpodder" ? storedUsername : "",
      password: "",
    },
    validators: { onChange: gpodderSchema },
    onSubmit: async ({ value }) => {
      setIsSigningIn(true);
      try {
        const account = await signInGpodderAccount(value);
        if (account.devices.length === 0) {
          await finishGpodder(account, account.newDeviceId);
        } else {
          setPendingAccount(account);
          deviceSheetRef.current?.present();
        }
      } catch (error) {
        showConnectError(error);
      } finally {
        setIsSigningIn(false);
      }
    },
  });

  const finishGpodder = async (account: GpodderAccount, deviceId: string) => {
    await connectGpodder(account, deviceId);
    setPendingAccount(null);
    showSuccessToast(t("app.settings.integrations.gpodder.connectionSuccess"));
  };

  const handleDevicePicked = async (deviceId: string) => {
    if (!pendingAccount) return;
    setIsSigningIn(true);
    try {
      await finishGpodder(pendingAccount, deviceId);
    } catch (error) {
      showConnectError(error);
    } finally {
      setIsSigningIn(false);
    }
  };

  const deviceOptions = pendingAccount
    ? [
        ...pendingAccount.devices.map((device) => ({
          label: t("app.settings.integrations.gpodder.deviceSubscriptions", {
            caption: device.caption,
            count: device.subscriptions,
          }),
          value: device.id,
        })),
        {
          label: t("app.settings.integrations.gpodder.newDevice"),
          value: pendingAccount.newDeviceId,
        },
      ]
    : [];

  const nextcloudForm = useForm({
    defaultValues: {
      serverUrl: storedProvider === "nextcloud" ? storedServerUrl : "",
    },
    validators: { onChange: nextcloudSchema },
    onSubmit: async ({ value }) => {
      setIsSigningIn(true);
      try {
        const status = await connectNextcloud(value.serverUrl);
        if (status === "connected") {
          showSuccessToast(
            t("app.settings.integrations.gpodder.connectionSuccess"),
          );
        } else {
          showErrorToast(t("app.settings.integrations.gpodder.notAuthorized"));
        }
      } catch (error) {
        showConnectError(error);
      } finally {
        setIsSigningIn(false);
      }
    },
  });

  const handleSyncNow = async () => {
    setIsSyncing(true);
    try {
      const outcome = await syncGpodderNow();
      if (outcome === "synced") {
        showSuccessToast(t("app.settings.integrations.gpodder.syncSuccess"));
      } else if (outcome === "offline") {
        showErrorToast(t("app.settings.integrations.gpodder.syncOffline"));
      } else if (outcome === "auth") {
        showErrorToast(t("app.settings.integrations.gpodder.sessionExpired"));
      } else if (outcome === "error") {
        showErrorToast(t("app.settings.integrations.gpodder.syncFailed"));
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleRemove = () => {
    setConfirmRemove(false);
    disconnectGpodderSync();
    showSuccessToast(t("app.settings.integrations.gpodder.removedMessage"));
  };

  const statusText =
    lastSyncError === "network"
      ? t("app.settings.integrations.gpodder.lastSyncFailedNetwork")
      : lastSyncError === "server"
        ? t("app.settings.integrations.gpodder.lastSyncFailedServer")
        : lastSyncAt
          ? t("app.settings.integrations.gpodder.lastSynced", {
              time: formatDistanceToNow(new Date(lastSyncAt)),
            })
          : t("app.settings.integrations.gpodder.neverSynced");

  const inputClassName =
    "border border-primary-600 bg-primary-600 data-[focus=true]:border-emerald-500 data-[invalid=true]:border-red-500 rounded-md px-4 py-2";

  const signInButton = (onPress: () => void, label: string) => (
    <HStack className="items-center justify-center mt-2">
      <FadeOutScaleDown
        disabled={isSigningIn}
        onPress={() => {
          if (!isSigningIn) onPress();
        }}
        className="items-center justify-center py-3 px-8 border border-emerald-500 bg-emerald-500 rounded-full"
      >
        {isSigningIn ? (
          <Spinner color="rgb(41, 41, 41)" />
        ) : (
          <Text className="text-primary-800 font-bold text-lg">{label}</Text>
        )}
      </FadeOutScaleDown>
    </HStack>
  );

  return (
    <SettingsScreenScaffold
      title={t("app.settings.integrations.gpodder.title")}
    >
      <VStack className="gap-y-4">
        <HStack className="items-center justify-between py-2">
          <Text className="text-primary-100 text-sm w-3/5">
            {t("app.settings.integrations.gpodder.longDescription")}
          </Text>
          <Badge
            className={cn(
              "rounded-full normal-case py-1 px-3",
              isConnected ? "bg-emerald-100" : "bg-primary-100",
            )}
            size="lg"
            variant="solid"
            action={isConnected ? "success" : "muted"}
          >
            <BadgeText
              className={cn(
                "normal-case text-center",
                isConnected ? "text-emerald-700" : "text-primary-700",
              )}
            >
              {isConnected
                ? t("app.settings.integrations.statuses.configured")
                : t("app.settings.integrations.statuses.notConfigured")}
            </BadgeText>
          </Badge>
        </HStack>

        <SettingsNotice
          tone="info"
          message={t("app.settings.integrations.gpodder.onDeviceOnlyNote")}
        />

        {sessionExpired && (
          <SettingsNotice
            message={t("app.settings.integrations.gpodder.sessionExpired")}
          />
        )}

        {isConnected ? (
          <>
            <VStack className="gap-y-1">
              <Text className="text-white">
                {t("app.settings.integrations.gpodder.connectedAs", {
                  username: storedUsername,
                  host: hostOf(storedServerUrl),
                })}
              </Text>
              <Text className="text-primary-100 text-sm">{statusText}</Text>
            </VStack>
            <HStack className="items-center justify-center gap-x-4 mt-2">
              <FadeOutScaleDown
                disabled={isSyncing}
                onPress={() => {
                  if (!isSyncing) void handleSyncNow();
                }}
                className="items-center justify-center py-3 px-8 border border-emerald-500 bg-emerald-500 rounded-full"
              >
                {isSyncing ? (
                  <Spinner color="rgb(41, 41, 41)" />
                ) : (
                  <Text className="text-primary-800 font-bold text-lg">
                    {t("app.settings.integrations.gpodder.syncNowAction")}
                  </Text>
                )}
              </FadeOutScaleDown>
              <FadeOutScaleDown
                onPress={() => setConfirmRemove(true)}
                className="items-center justify-center py-3 px-8 border border-red-500 bg-red-500 rounded-full"
              >
                <Text className="text-primary-800 font-bold text-lg">
                  {t("app.shared.delete")}
                </Text>
              </FadeOutScaleDown>
            </HStack>
          </>
        ) : (
          <>
            <SelectFieldRow
              label={t("app.settings.integrations.gpodder.providerLabel")}
              value={t(
                `app.settings.integrations.gpodder.providers.${provider}`,
              )}
              placeholder={t("app.settings.integrations.gpodder.providerLabel")}
              onPress={() => providerSheetRef.current?.present()}
            />
            <Box className="h-px bg-primary-500" />

            {provider === "nextcloud" ? (
              <>
                <nextcloudForm.Field name="serverUrl">
                  {(field) => (
                    <FormControl isInvalid={showFieldError(field)}>
                      <Heading
                        className="text-white font-normal mb-2"
                        size="sm"
                      >
                        {t("app.settings.integrations.gpodder.serverUrlLabel")}
                      </Heading>
                      <Input className={inputClassName}>
                        <UrlInputField
                          value={field.state.value}
                          onChangeText={field.handleChange}
                          onBlur={() => handleFieldBlur(field)}
                          placeholder="cloud.example.com"
                          placeholderTextColor={primary50}
                        />
                      </Input>
                      <FieldError field={field} />
                      <Text className="text-primary-100 text-sm mt-2">
                        {t(
                          "app.settings.integrations.gpodder.nextcloudServerUrlHint",
                        )}
                      </Text>
                    </FormControl>
                  )}
                </nextcloudForm.Field>
                {isSigningIn && (
                  <Text className="text-primary-100 text-sm text-center">
                    {t(
                      "app.settings.integrations.gpodder.nextcloudBrowserHint",
                    )}
                  </Text>
                )}
                {signInButton(
                  () => nextcloudForm.handleSubmit(),
                  t("app.settings.integrations.gpodder.nextcloudSignInAction"),
                )}
              </>
            ) : (
              <>
                <gpodderForm.Field name="serverUrl">
                  {(field) => (
                    <FormControl isInvalid={showFieldError(field)}>
                      <Heading
                        className="text-white font-normal mb-2"
                        size="sm"
                      >
                        {t("app.settings.integrations.gpodder.serverUrlLabel")}
                      </Heading>
                      <Input className={inputClassName}>
                        <UrlInputField
                          value={field.state.value}
                          onChangeText={field.handleChange}
                          onBlur={() => handleFieldBlur(field)}
                          placeholder="gpodder.net"
                          placeholderTextColor={primary50}
                        />
                      </Input>
                      <FieldError field={field} />
                      <Text className="text-primary-100 text-sm mt-2">
                        {t(
                          "app.settings.integrations.gpodder.gpodderServerUrlHint",
                        )}
                      </Text>
                    </FormControl>
                  )}
                </gpodderForm.Field>
                <gpodderForm.Field name="username">
                  {(field) => (
                    <FormControl isInvalid={showFieldError(field)}>
                      <Heading
                        className="text-white font-normal mb-2"
                        size="sm"
                      >
                        {t("app.settings.integrations.gpodder.usernameLabel")}
                      </Heading>
                      <Input className={inputClassName}>
                        <InputField
                          value={field.state.value}
                          onChangeText={field.handleChange}
                          onBlur={() => handleFieldBlur(field)}
                          className="text-md text-white"
                          autoCapitalize="none"
                          autoCorrect={false}
                          autoComplete="username"
                        />
                      </Input>
                      <FieldError field={field} />
                    </FormControl>
                  )}
                </gpodderForm.Field>
                <gpodderForm.Field name="password">
                  {(field) => (
                    <FormControl isInvalid={showFieldError(field)}>
                      <Heading
                        className="text-white font-normal mb-2"
                        size="sm"
                      >
                        {t("app.settings.integrations.gpodder.passwordLabel")}
                      </Heading>
                      <Input className={inputClassName}>
                        <InputField
                          value={field.state.value}
                          onChangeText={field.handleChange}
                          onBlur={() => handleFieldBlur(field)}
                          className="text-md text-white"
                          autoCapitalize="none"
                          autoCorrect={false}
                          autoComplete="password"
                          secureTextEntry={!showPassword}
                        />
                        <InputSlot>
                          <Pressable
                            onPress={() => setShowPassword((v) => !v)}
                            accessibilityRole="button"
                            accessibilityLabel={
                              showPassword
                                ? t("auth.login.hidePassword")
                                : t("auth.login.showPassword")
                            }
                          >
                            {showPassword ? (
                              <EyeOffIcon size={20} color={white} />
                            ) : (
                              <EyeIcon size={20} color={white} />
                            )}
                          </Pressable>
                        </InputSlot>
                      </Input>
                      <FieldError field={field} />
                    </FormControl>
                  )}
                </gpodderForm.Field>
                {pendingAccount && (
                  <VStack className="gap-y-1">
                    <SelectFieldRow
                      label={t("app.settings.integrations.gpodder.deviceLabel")}
                      value={undefined}
                      placeholder={t(
                        "app.settings.integrations.gpodder.deviceLabel",
                      )}
                      onPress={() => deviceSheetRef.current?.present()}
                    />
                    <Text className="text-primary-100 text-sm">
                      {t("app.settings.integrations.gpodder.deviceHint")}
                    </Text>
                  </VStack>
                )}
                {signInButton(
                  () => gpodderForm.handleSubmit(),
                  t("app.settings.integrations.gpodder.signInAction"),
                )}
              </>
            )}
          </>
        )}
      </VStack>
      <SelectBottomSheet
        sheetRef={deviceSheetRef}
        title={t("app.settings.integrations.gpodder.deviceLabel")}
        options={deviceOptions}
        selectedValues={[]}
        onSelect={(value) => void handleDevicePicked(value)}
      />
      <SelectBottomSheet
        sheetRef={providerSheetRef}
        title={t("app.settings.integrations.gpodder.providerLabel")}
        options={PROVIDERS.map((value) => ({
          label: t(`app.settings.integrations.gpodder.providers.${value}`),
          value,
        }))}
        selectedValues={[provider]}
        onSelect={(value) => setProvider(value as GpodderProvider)}
      />
      <ConfirmActionDialog
        isOpen={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        title={t("app.settings.integrations.gpodder.removeTitle")}
        description={t("app.settings.integrations.gpodder.removeDescription")}
        confirmLabel={t("app.shared.delete")}
        cancelLabel={t("app.shared.cancel")}
        confirmVariant="danger"
        onConfirm={handleRemove}
      />
    </SettingsScreenScaffold>
  );
}
