import { SelectPortalContext } from "@gluestack-ui/core/lib/esm/select/creator/SelectContext";
import { useForm } from "@tanstack/react-form";
import axios from "axios";
import { formatISO } from "date-fns/formatISO";
import { useLocalSearchParams } from "expo-router";
import EyeIcon from "lucide-react-native/icons/eye";
import EyeOffIcon from "lucide-react-native/icons/eye-off";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Linking, Platform } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import Logo from "@/assets/images/logo.svg";
import ApiKeyNotice from "@/components/auth/ApiKeyNotice";
import CertificateTrustDialog from "@/components/auth/CertificateTrustDialog";
import LocalLibraryInfoDialog from "@/components/auth/LocalLibraryInfoDialog";
import PluginLoginDetect from "@/components/auth/PluginLoginDetect";
import PluginLoginNotice from "@/components/auth/PluginLoginNotice";
import SsoAutoDetect from "@/components/auth/SsoAutoDetect";
import SsoNotice from "@/components/auth/SsoNotice";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import AdvancedSettingsSection from "@/components/forms/AdvancedSettingsSection";
import ClientCertificateField from "@/components/forms/ClientCertificateField";
import CustomHeadersField from "@/components/forms/CustomHeadersField";
import FallbackUrlField from "@/components/forms/FallbackUrlField";
import FieldError, {
  handleFieldBlur,
  showFieldError,
} from "@/components/forms/FieldError";
import LibraryPathField from "@/components/forms/LibraryPathField";
import LocalPathsField from "@/components/forms/LocalPathsField";
import PlainPasswordAuthField from "@/components/forms/PlainPasswordAuthField";
import ServerTypeSelector from "@/components/forms/ServerTypeSelector";
import SingleSignOnField from "@/components/forms/SingleSignOnField";
import UrlInputField, {
  protocolsForServerType,
  realignUrlProtocol,
} from "@/components/forms/UrlInputField";
import LoginBackground from "@/components/LoginBackground";
import ServerTypeIcon from "@/components/ServerTypeIcon";
import {
  Avatar,
  AvatarFallbackText,
  AvatarGroup,
} from "@/components/ui/avatar";
import { Box } from "@/components/ui/box";
import { Center } from "@/components/ui/center";
import {
  Checkbox,
  CheckboxIcon,
  CheckboxIndicator,
  CheckboxLabel,
} from "@/components/ui/checkbox";
import { FormControl } from "@/components/ui/form-control";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { CheckIcon, ChevronDownIcon } from "@/components/ui/icon";
import { Input, InputField, InputSlot } from "@/components/ui/input";
import { Pressable } from "@/components/ui/pressable";
import {
  Select,
  SelectBackdrop,
  SelectContent,
  SelectDragIndicator,
  SelectDragIndicatorWrapper,
  SelectIcon,
  SelectInput,
  SelectPortal,
  SelectScrollView,
  SelectTrigger,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import {
  Toast,
  ToastDescription,
  ToastTitle,
  useToast,
} from "@/components/ui/toast";
import { VStack } from "@/components/ui/vstack";
import {
  hostnameFromUrl,
  isSslTrustAvailable,
  trustCertificate,
} from "@/modules/ssl-trust";
import {
  ApiKeyRequiredError,
  authenticateWithFallback,
  InvalidCredentialsError,
  LoginFailedError,
  loginFailureMessage,
  loginFailureStatus,
  looksLikeNavidromeApiKey,
  type OidcCredentials,
  SslUntrustedError,
} from "@/services/auth/authenticate";
import { sessionUsernameFor } from "@/services/auth/sessionUsername";
import {
  isNetworkShareType,
  speaksHttpType,
  usesSubsonicAuthType,
} from "@/services/backend/serverTraits";
import { reportError, scrubUrl } from "@/services/errorReporting";
import { parseSmbUrl } from "@/services/fileSource/smbAddress";
import { foldersRemoved, samePaths } from "@/services/local/paths";
import { navidromeCreatePlayerUrl } from "@/services/navidrome/appConfig";
import { OidcDiscoveryError } from "@/services/oidc/discovery";
import {
  resolveSsoTarget,
  type SsoTarget,
  saveOidcSession,
  signInToTarget,
} from "@/services/oidc/flow";
import { OidcSignInError, type OidcTokens } from "@/services/oidc/signIn";
import { syncSslClientCertificates, syncSslProxy } from "@/services/sslTrust";
import useAuth, { type AuthMethod, loginSchema } from "@/stores/auth";
import { flagLocalRescanOnEntry } from "@/stores/localLibrary";
import { useOidcBase } from "@/stores/oidc";
import useRecentPlays from "@/stores/recentPlays";
import useServers, {
  cleanOptionalUrl,
  headerRecordToRows,
  headerRowsToRecord,
  isBlankUrlInput,
  type Server,
  type ServerType,
  type ServerUser,
} from "@/stores/servers";
import { normalizeServerUrl } from "@/utils/serverUrl";
import { TOAST_DURATION } from "@/utils/toastDuration";

function ServerSelectRow({
  server,
  users,
}: {
  server: Server;
  users: ServerUser[];
}) {
  const { onValueChange, handleClose } = useContext(SelectPortalContext);
  return (
    <FadeOutScaleDown
      className="mb-4 w-full"
      onPress={() => {
        onValueChange?.(server.id);
        handleClose?.();
      }}
    >
      <VStack className="bg-primary-600 px-4 py-2 w-full rounded-md border border-primary-600">
        <HStack className="items-start justify-between">
          <HStack className="mr-3">
            <ServerTypeIcon type={server.type} size={28} />
          </HStack>
          <VStack className="flex-1">
            <Heading size="md" className="text-white" numberOfLines={1}>
              {server.name}
            </Heading>
            <Text className="text-primary-100 text-sm mb-2" numberOfLines={1}>
              {server.url}
            </Text>
            {users.length > 0 && (
              <AvatarGroup>
                {users.slice(0, 4).map((u) => (
                  <Avatar
                    key={`${u.serverId}:${u.username}`}
                    className="bg-primary-400 w-8 h-8"
                  >
                    <AvatarFallbackText>{u.username}</AvatarFallbackText>
                  </Avatar>
                ))}
              </AvatarGroup>
            )}
          </VStack>
        </HStack>
      </VStack>
    </FadeOutScaleDown>
  );
}

export default function LoginScreen() {
  const [white, primary800] = Uniwind.getCSSVariable([
    "--color-white",
    "--color-primary-800",
  ]) as string[];
  const { t } = useTranslation();
  const toast = useToast();
  const params = useLocalSearchParams<{
    serverId?: string;
    username?: string;
  }>();
  const servers = useServers((store) => store.servers);
  const allUsers = useServers((store) => store.users);
  const addServer = useServers((store) => store.addServer);
  const setCurrentServer = useServers((store) => store.setCurrentServer);
  const addOrUpdateUser = useServers((store) => store.addOrUpdateUser);
  const login = useAuth((store) => store.login);
  const insets = useSafeAreaInsets();
  // biome-ignore lint/suspicious/noExplicitAny: gluestack ref typing
  const usernameRef = useRef<any>(null);
  // biome-ignore lint/suspicious/noExplicitAny: gluestack ref typing
  const passwordRef = useRef<any>(null);

  const preselectedServer = useMemo(
    () =>
      params.serverId
        ? servers.find((s) => s.id === params.serverId)
        : servers.find((s) => s.current),
    [params.serverId, servers],
  );

  const savedSignInMethod = (
    serverId: string | undefined,
    username?: string,
  ): AuthMethod => {
    const users = allUsers.filter((u) => u.serverId === serverId);
    const named = username
      ? users.filter((u) => u.username === username)
      : users;
    return named.length > 0 && named.every((u) => u.authMethod === "apiKey")
      ? "apiKey"
      : "password";
  };

  const [showPassword, setShowPassword] = useState(false);
  const [showLocalInfo, setShowLocalInfo] = useState(false);
  // URL whose certificate the user is being asked to trust (TOFU). Set when a
  // login attempt fails with an untrusted TLS certificate; cleared on
  // cancel/trust.
  const [sslPromptUrl, setSslPromptUrl] = useState<string | null>(null);
  // Single sign-on is switched on automatically when the server turns out to
  // publish it — until the user flips the switch themselves, which then wins.
  const [ssoTouched, setSsoTouched] = useState(false);
  const [ssoIssuerHost, setSsoIssuerHost] = useState<string | null>(null);
  const [apiKeyHelpUrl, setApiKeyHelpUrl] = useState<string | null>(null);
  const [pluginLogins, setPluginLogins] = useState<string[]>([]);
  const [isTypingUrl, setIsTypingUrl] = useState(false);
  // Keys the server lookups, which fail on a certificate nobody has trusted yet.
  const [trustCount, setTrustCount] = useState(0);
  // Pre-check when this server+user already has a saved password (e.g. an avatar
  // re-login). Initial value only; the user can toggle it freely afterwards.
  const [saveCredentials, setSaveCredentials] = useState(() =>
    preselectedServer && params.username
      ? allUsers.some(
          (u) =>
            u.serverId === preselectedServer.id &&
            u.username === params.username &&
            !!u.password,
        )
      : false,
  );

  const form = useForm({
    defaultValues: {
      username: params.username ?? "",
      password: "",
      url: preselectedServer?.url ?? "https://",
      type: (preselectedServer?.type ?? "navidrome") as ServerType,
      paths: (preselectedServer?.paths ?? []) as string[],
      libraryPath: preselectedServer?.libraryPath ?? "",
      mtlsAlias: preselectedServer?.mtlsAlias ?? "",
      fallbackUrl: preselectedServer?.fallbackUrl ?? "",
      headers: headerRecordToRows(preselectedServer?.headers),
      plainPasswordAuth: !!preselectedServer?.plainPasswordAuth,
      authMethod: (preselectedServer?.oidc
        ? "oidc"
        : savedSignInMethod(
            preselectedServer?.id,
            params.username,
          )) as AuthMethod,
      oidcIssuer: preselectedServer?.oidc?.issuer ?? "",
      oidcClientId: preselectedServer?.oidc?.clientId ?? "",
    },
    validators: {
      onChange: loginSchema,
    },
    onSubmit: async ({ value }) => {
      try {
        const trimmedUrl = normalizeServerUrl(value.url ?? "");
        const trimmedUsername = (value.username ?? "").trim();
        const trimmedPassword = (value.password ?? "").trim();
        const serverType: ServerType = value.type;

        if (serverType === "local") {
          const paths = (value.paths ?? [])
            .map((p) => p.trim())
            .filter(Boolean);
          if (paths.length === 0) {
            toast.show({
              placement: "top",
              duration: TOAST_DURATION.default,
              render: () => (
                <Toast action="error">
                  <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
                  <ToastDescription>
                    {t("auth.login.localNoPaths")}
                  </ToastDescription>
                </Toast>
              ),
            });
            return;
          }
          // Single local server (no remote URL, no multiple accounts): a fixed
          // sentinel URL/username so the per-(server,user) scope is stable.
          const existing = servers.find((s) => s.type === "local");
          const localPathsChanged =
            !!existing && !samePaths(existing.paths ?? [], paths);
          const localFoldersRemoved =
            !!existing && foldersRemoved(existing.paths ?? [], paths);
          // Folders changed since the last session: flag a rescan so the app
          // layout re-opens the indexing gate once the store rehydrates (doing
          // it here, pre-hydration, would clobber the persisted favourites).
          if (localPathsChanged) {
            flagLocalRescanOnEntry();
          }
          const server = addServer({
            name: existing?.name ?? t("auth.login.localLibraryName"),
            url: "local",
            type: "local",
            paths,
          });
          setCurrentServer(server.id);
          login({
            serverId: server.id,
            url: "local",
            username: "local",
            password: "",
            serverType: "local",
          });
          // A dropped folder prunes its albums, so home shortcuts pointing at
          // them go stale. Clear now that the scope is `local` (post-login);
          // clearing over stale/empty is the intent, so hydration timing is moot.
          if (localFoldersRemoved) {
            useRecentPlays.getState().clearRecentPlays();
          }
        } else {
          // The same shape check the server forms run before saving: `z.url()`
          // accepts `smb://host` with no share name, so without this the only
          // feedback is a failed sign-in — and the message that explains the
          // right shape needs i18n, which the schema can't reach.
          const smbAddresses =
            serverType === "smb"
              ? [trimmedUrl, value.fallbackUrl].filter(
                  (address) => !isBlankUrlInput(address),
                )
              : [];
          if (smbAddresses.some((address) => !parseSmbUrl(address))) {
            toast.show({
              placement: "top",
              duration: TOAST_DURATION.longer,
              render: () => (
                <Toast action="error">
                  <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
                  <ToastDescription>
                    {t("auth.login.smbUrlInvalid")}
                  </ToastDescription>
                </Toast>
              ),
            });
            return;
          }
          const mtlsAlias = speaksHttpType(serverType)
            ? value.mtlsAlias?.trim() || undefined
            : undefined;
          const fallbackUrl = cleanOptionalUrl(value.fallbackUrl);
          // SMB speaks its own wire protocol, so there is no request to put a
          // header on — services/serverHeaders.ts drops them for it anyway.
          const headers = speaksHttpType(serverType)
            ? headerRowsToRecord(value.headers)
            : undefined;
          // Only meaningful for the Subsonic backends; Jellyfin authenticates
          // with an access token, and the index-backed types have no Subsonic
          // endpoint at all, so neither ever sees these params.
          const plainPasswordAuth =
            usesSubsonicAuthType(serverType) && !!value.plainPasswordAuth;
          // Single sign-on: find the server's IdP and sign in there first. The
          // tokens then authenticate everything that follows, starting with
          // the sign-in requests below.
          const useSso =
            value.authMethod === "oidc" && usesSubsonicAuthType(serverType);
          const useApiKey =
            value.authMethod === "apiKey" && usesSubsonicAuthType(serverType);
          let ssoTarget: SsoTarget | null = null;
          let ssoTokens: OidcTokens | null = null;
          if (useSso) {
            ssoTarget = await resolveSsoTarget({
              urls: [trimmedUrl, fallbackUrl].filter((u): u is string => !!u),
              headers,
              issuer: value.oidcIssuer,
              clientId: value.oidcClientId,
            });
            if (!ssoTarget) {
              throw new LoginFailedError(
                "SSO: server publishes no protected resource metadata",
                t("auth.login.oidcNotFound"),
              );
            }
            ssoTokens = await signInToTarget(ssoTarget);
            if (!ssoTokens) return;
          }
          const oidc: OidcCredentials | undefined = ssoTokens
            ? { accessToken: ssoTokens.accessToken, idToken: ssoTokens.idToken }
            : undefined;
          // Register the client cert with the native KeyManager before the
          // handshake so mTLS servers get it presented on this first request —
          // for both routes, since either may be the one we end up talking to.
          await syncSslClientCertificates({
            url: trimmedUrl,
            fallbackUrl,
            alias: mtlsAlias,
          });
          const existing = servers.find((s) => s.url === trimmedUrl);
          // `joel` on a server that already holds `Joel`'s data signs in as
          // `Joel`, or the session would open an empty storage scope.
          const adoptSpelling = (name: string) =>
            existing
              ? sessionUsernameFor(
                  { id: existing.id, type: serverType },
                  name,
                  allUsers
                    .filter((u) => u.serverId === existing.id)
                    .map((u) => u.username),
                )
              : name;
          // Under SSO the credential fields are hidden, so anything left in
          // them (a demo fill, an earlier attempt) must not tag along.
          const typedUsername =
            !useSso && !useApiKey && trimmedUsername
              ? adoptSpelling(trimmedUsername)
              : "";
          const password = useSso ? "" : trimmedPassword;
          const { options, activeUrl } = await authenticateWithFallback(
            serverType,
            trimmedUrl,
            fallbackUrl,
            typedUsername,
            password,
            headers,
            plainPasswordAuth,
            oidc,
            useApiKey,
          );
          // Under SSO the server names the user; that wins over anything typed.
          const username = options.username
            ? adoptSpelling(options.username)
            : typedUsername;
          // Narrowing or widening a share's scanned sub-path changes which files
          // belong to the library, so the index has to be reconciled. Flagged
          // here (pre-hydration) for the same reason the local branch does it:
          // the app layout re-opens the indexing gate once the store rehydrates.
          if (
            isNetworkShareType(serverType) &&
            existing &&
            (existing.libraryPath ?? "") !== (value.libraryPath?.trim() ?? "")
          ) {
            flagLocalRescanOnEntry();
          }
          const fallbackName = `${t("app.servers.defaultServer")} (${formatISO(new Date())})`;
          const server = addServer({
            name: existing?.name ?? fallbackName,
            url: trimmedUrl,
            type: serverType,
            libraryPath: isNetworkShareType(serverType)
              ? value.libraryPath?.trim() || undefined
              : undefined,
            mtlsAlias,
            fallbackUrl,
            // Empty (not undefined) when the user cleared every row, so
            // re-logging into a saved server drops its old headers.
            headers: headers ?? {},
            plainPasswordAuth,
            // A password sign-in on a server that used SSO turns it back into a
            // password server; the overrides only exist under SSO.
            oidc: usesSubsonicAuthType(serverType)
              ? useSso
                ? { issuer: value.oidcIssuer, clientId: value.oidcClientId }
                : null
              : undefined,
          });
          // Persist the password only when the user opted in; passing undefined
          // clears any previously saved password for this server+user.
          addOrUpdateUser({
            serverId: server.id,
            username,
            password: saveCredentials && password ? password : undefined,
            ...(useApiKey ? { authMethod: "apiKey" as const } : {}),
          });
          // Before login(): the session's bearer header is published from the
          // token store the moment the auth store flips.
          if (ssoTarget && ssoTokens) {
            saveOidcSession(server.id, username, ssoTarget, ssoTokens);
          }
          setCurrentServer(server.id);
          // `activeUrl` may be the fallback: the scope is keyed on serverId, so
          // which route we signed in through doesn't affect where state lives.
          login({
            serverId: server.id,
            url: activeUrl,
            username,
            password,
            ...options,
          });
          // Register the fallback origin as an iOS proxy upstream now that the
          // server is saved; without it, streaming over a self-signed fallback
          // fails silently under AVPlayer.
          await syncSslProxy();
        }
        toast.show({
          placement: "top",
          duration: TOAST_DURATION.default,
          render: () => (
            <Toast action="success">
              <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
              <ToastDescription>
                {t("auth.login.loginSuccessMessage")}
              </ToastDescription>
            </Toast>
          ),
        });
      } catch (error) {
        // Untrusted TLS certificate: offer Trust-On-First-Use instead of a
        // generic error, so the user can inspect and accept a self-signed cert
        // and retry. Not reported to Sentry — it's an expected, recoverable
        // state for self-hosted servers.
        if (error instanceof SslUntrustedError) {
          setSslPromptUrl(error.url);
          return;
        }
        if (
          error instanceof InvalidCredentialsError &&
          value.authMethod === "password" &&
          usesSubsonicAuthType(value.type) &&
          looksLikeNavidromeApiKey(value.password)
        ) {
          form.setFieldValue("authMethod", "apiKey");
          toast.show({
            placement: "top",
            duration: TOAST_DURATION.longer,
            render: () => (
              <Toast action="error">
                <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
                <ToastDescription>
                  {t("auth.login.apiKeyPastedAsPassword")}
                </ToastDescription>
              </Toast>
            ),
          });
          return;
        }
        if (error instanceof ApiKeyRequiredError) {
          form.setFieldValue("authMethod", "apiKey");
          form.setFieldValue("password", "");
          setApiKeyHelpUrl(error.helpUrl);
          toast.show({
            placement: "top",
            duration: TOAST_DURATION.longer,
            render: () => (
              <Toast action="error">
                <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
                <ToastDescription>{error.userMessage}</ToastDescription>
              </Toast>
            ),
          });
          return;
        }
        // A sign-in the IdP refused or that never found an IdP: say so in
        // terms of SSO rather than "check your password".
        const ssoMessage =
          error instanceof OidcSignInError
            ? t("auth.login.oidcSignInFailed", { reason: error.message })
            : error instanceof OidcDiscoveryError
              ? t("auth.login.oidcDiscoveryFailed")
              : null;
        // Login failures never reach the axios interceptors (auth uses its own
        // bare client), so report them here — otherwise this whole class of bug
        // is invisible in Sentry. Tagged `auth` (not `api`) and without a
        // `backend` so the offline / server-unreachable gates in reportError
        // don't suppress it: during a fresh login the reachability probe hasn't
        // confirmed the not-yet-active server.
        reportError(error, {
          area: "auth",
          endpoint: `${value.type} login`,
          // Not just the HTTP status: a Subsonic server rejects over a 200 with
          // an error envelope, so the code it sent is the status that matters.
          status: loginFailureStatus(error),
          extra: {
            serverType: value.type,
            url: scrubUrl((value.url ?? "").trim()),
            hasResponse: axios.isAxiosError(error)
              ? !!error.response
              : undefined,
          },
        });
        toast.show({
          placement: "top",
          duration: TOAST_DURATION.default,
          render: () => (
            <Toast action="error">
              <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
              <ToastDescription>
                {ssoMessage ??
                  (axios.isAxiosError(error)
                    ? t("auth.login.loginErrorMessage")
                    : loginFailureMessage(error))}
              </ToastDescription>
            </Toast>
          ),
        });
      }
    },
  });

  useEffect(() => {
    if (params.username) {
      passwordRef.current?.focus();
    } else if (params.serverId) {
      usernameRef.current?.focus();
    }
  }, [params.serverId, params.username]);

  // Landed here because the IdP refused to refresh an SSO session: explain,
  // once, rather than leave it looking like a crash back to the sign-in page.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once on mount
  useEffect(() => {
    if (!useOidcBase.getState().expiredNotice) return;
    useOidcBase.getState().setExpiredNotice(null);
    toast.show({
      placement: "top",
      duration: TOAST_DURATION.longer,
      render: () => (
        <Toast action="error">
          <ToastTitle>{t("auth.login.oidcSessionExpiredTitle")}</ToastTitle>
          <ToastDescription>
            {t("auth.login.oidcSessionExpired")}
          </ToastDescription>
        </Toast>
      ),
    });
  }, []);

  const handleServerChange = (serverId: string) => {
    const server = servers.find((s) => s.id === serverId);
    if (!server) return;
    setCurrentServer(server.id);
    form.setFieldValue("url", server.url);
    form.setFieldValue("username", "");
    form.setFieldValue("password", "");
    form.setFieldValue("type", server.type);
    form.setFieldValue("paths", server.paths ?? []);
    form.setFieldValue("mtlsAlias", server.mtlsAlias ?? "");
    // Without this the previously selected server's fallback would leak into
    // the newly selected one.
    form.setFieldValue("fallbackUrl", server.fallbackUrl ?? "");
    form.setFieldValue("plainPasswordAuth", !!server.plainPasswordAuth);
    form.setFieldValue("oidcIssuer", server.oidc?.issuer ?? "");
    form.setFieldValue("oidcClientId", server.oidc?.clientId ?? "");
    form.setFieldValue(
      "authMethod",
      server.oidc ? "oidc" : savedSignInMethod(server.id),
    );
    setSsoTouched(false);
    setSsoIssuerHost(null);
    setIsTypingUrl(false);
    setApiKeyHelpUrl(null);
    if (server.type !== "local" && !server.oidc) {
      setTimeout(() => usernameRef.current?.focus(), 250);
    }
  };

  const handleDemoModePress = () => {
    form.setFieldValue("url", "https://demo.navidrome.org");
    form.setFieldValue("username", "demo");
    form.setFieldValue("password", "demo");
    form.setFieldValue("type", "navidrome");
    form.setFieldValue("authMethod", "password");
  };

  const handleNavidromeSetupHelpPress = () => {
    Linking.openURL("https://www.navidrome.org/docs/installation/");
  };

  const handleJellyfinSetupHelpPress = () => {
    Linking.openURL("https://jellyfin.org/docs/general/quick-start");
  };

  const selectServerType = (next: ServerType) => {
    form.setFieldValue("type", next);
    // The URL field goes away with this one, without a blur.
    if (next === "local") setIsTypingUrl(false);
    setApiKeyHelpUrl(null);
    if (
      !usesSubsonicAuthType(next) &&
      form.state.values.authMethod === "apiKey"
    ) {
      form.setFieldValue("authMethod", "password");
    }
    const protocols = protocolsForServerType(next);
    form.setFieldValue("url", (current) =>
      realignUrlProtocol(current, protocols),
    );
    // The fallback is a second route to the same server, so it changes scheme
    // with it. Left blank it stays blank — re-scheming an empty field would
    // only show the user a protocol they never typed.
    form.setFieldValue("fallbackUrl", (current) =>
      isBlankUrlInput(current)
        ? current
        : realignUrlProtocol(current, protocols),
    );
  };

  const triggerLabel =
    preselectedServer?.name ?? t("auth.login.serverPlaceholder");

  return (
    <Box className="flex-1 bg-primary-800">
      <LoginBackground />
      <KeyboardAwareScrollView
        bottomOffset={24}
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + 24,
          paddingBottom: insets.bottom + 24,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Box className="px-6 w-full max-w-[480px] self-center">
          <Center className="mb-4 ">
            <Logo width={64} height={64} />
          </Center>
          <Heading size="2xl" className="text-white font-bold mb-6">
            {t("auth.login.title")}
          </Heading>
          {servers && servers.length > 0 && (
            <Box>
              <Select onValueChange={handleServerChange}>
                <SelectTrigger className="bg-primary-600 border border-primary-600 rounded-md px-6 py-3 data-[focus=true]:border-emerald-500 data-[invalid=true]:border-red-500">
                  <SelectInput
                    placeholder={t("auth.login.serverPlaceholder")}
                    value={triggerLabel}
                    className="text-md text-white"
                    placeholderTextColor={white}
                  />
                  <SelectIcon as={ChevronDownIcon} />
                </SelectTrigger>
                <SelectPortal>
                  <SelectBackdrop />
                  <SelectContent className="bg-primary-600">
                    <SelectDragIndicatorWrapper className="mb-6">
                      <SelectDragIndicator />
                    </SelectDragIndicatorWrapper>
                    <SelectScrollView>
                      <Box className="p-6 w-full mb-12 divide-y divide-y-white">
                        {servers.map((server) => (
                          <ServerSelectRow
                            key={server.id}
                            server={server}
                            users={allUsers.filter(
                              (u) => u.serverId === server.id,
                            )}
                          />
                        ))}
                      </Box>
                    </SelectScrollView>
                  </SelectContent>
                </SelectPortal>
              </Select>
              <Text className="text-primary-100 text-center my-4">
                {t("auth.login.choice")}
              </Text>
            </Box>
          )}
          <form.Subscribe selector={(state) => state.values.type}>
            {(type) => (
              <Box className="mb-4">
                <ServerTypeSelector value={type} onChange={selectServerType} />
              </Box>
            )}
          </form.Subscribe>
          <form.Subscribe selector={(state) => state.values.type}>
            {(type) =>
              type === "local" ? (
                <form.Field name="paths">
                  {(field) => (
                    <LocalPathsField
                      value={field.state.value}
                      onChange={field.handleChange}
                    />
                  )}
                </form.Field>
              ) : (
                <>
                  <form.Field name="url">
                    {(field) => (
                      <FormControl
                        isInvalid={showFieldError(field)}
                        isDisabled={false}
                        isReadOnly={false}
                        isRequired={false}
                        className="mb-2 mt-0"
                      >
                        <Input className="border border-primary-600 bg-primary-600 data-[focus=true]:border-emerald-500 data-[invalid=true]:border-red-500 rounded-md px-6 py-2">
                          <UrlInputField
                            value={field.state.value}
                            onChangeText={(next) => {
                              field.handleChange(next);
                              setApiKeyHelpUrl(null);
                            }}
                            onFocus={() => setIsTypingUrl(true)}
                            onBlur={() => {
                              setIsTypingUrl(false);
                              handleFieldBlur(field);
                            }}
                            protocols={protocolsForServerType(type)}
                            placeholder={
                              type === "smb"
                                ? t("auth.login.smbUrlPlaceholder")
                                : t("auth.login.urlPlaceholder")
                            }
                          />
                        </Input>
                        <FieldError field={field} />
                      </FormControl>
                    )}
                  </form.Field>
                  {isNetworkShareType(type) && (
                    <form.Field name="libraryPath">
                      {(field) => <LibraryPathField field={field} />}
                    </form.Field>
                  )}
                  {usesSubsonicAuthType(type) && (
                    <form.Subscribe
                      selector={(state) =>
                        [
                          state.values.url,
                          state.values.headers,
                          state.values.oidcIssuer,
                          state.values.authMethod,
                        ] as const
                      }
                    >
                      {([url, headerRows, oidcIssuer, method]) => (
                        <>
                          <SsoAutoDetect
                            key={`sso-${trustCount}`}
                            isTyping={isTypingUrl}
                            url={url ?? ""}
                            headers={headerRowsToRecord(headerRows)}
                            onResult={(host) => {
                              setSsoIssuerHost(host);
                              if (
                                ssoTouched ||
                                form.state.values.authMethod === "apiKey"
                              )
                                return;
                              const saved = servers.find(
                                (s) => s.url === normalizeServerUrl(url ?? ""),
                              )?.oidc;
                              if (host) {
                                form.setFieldValue("authMethod", "oidc");
                              } else if (!saved && !oidcIssuer?.trim()) {
                                form.setFieldValue("authMethod", "password");
                              }
                            }}
                          />
                          {type === "navidrome" && method !== "oidc" && (
                            <PluginLoginDetect
                              key={`plugins-${trustCount}`}
                              isTyping={isTypingUrl}
                              url={url ?? ""}
                              headers={headerRowsToRecord(headerRows)}
                              onResult={setPluginLogins}
                            />
                          )}
                          {type === "navidrome" &&
                            method === "password" &&
                            pluginLogins.length > 0 && (
                              <PluginLoginNotice
                                labels={pluginLogins}
                                onUseApiKey={() =>
                                  form.setFieldValue("authMethod", "apiKey")
                                }
                              />
                            )}
                          {method === "oidc" && (
                            <SsoNotice
                              issuerHost={
                                oidcIssuer?.trim()
                                  ? hostnameFromUrl(oidcIssuer.trim()) || null
                                  : ssoIssuerHost
                              }
                              onUsePassword={() => {
                                setSsoTouched(true);
                                form.setFieldValue("authMethod", "password");
                              }}
                            />
                          )}
                        </>
                      )}
                    </form.Subscribe>
                  )}
                  <form.Subscribe selector={(state) => state.values.authMethod}>
                    {(method) =>
                      method === "oidc" && usesSubsonicAuthType(type) ? null : (
                        <>
                          {method === "apiKey" && usesSubsonicAuthType(type) ? (
                            <ApiKeyNotice
                              serverType={type}
                              helpUrl={apiKeyHelpUrl}
                              onCreateKey={
                                type === "navidrome" && pluginLogins.length > 0
                                  ? () =>
                                      Linking.openURL(
                                        navidromeCreatePlayerUrl(
                                          normalizeServerUrl(
                                            form.state.values.url ?? "",
                                          ),
                                        ),
                                      )
                                  : undefined
                              }
                              onUsePassword={() =>
                                form.setFieldValue("authMethod", "password")
                              }
                            />
                          ) : (
                            <form.Field name="username">
                              {(field) => (
                                <FormControl
                                  isInvalid={showFieldError(field)}
                                  size="md"
                                  isDisabled={false}
                                  isReadOnly={false}
                                  isRequired={false}
                                  className="my-2"
                                >
                                  <Input className="border border-primary-600 bg-primary-600 data-[focus=true]:border-emerald-500 data-[invalid=true]:border-red-500 rounded-md px-6 py-2">
                                    <InputField
                                      disableFullscreenUI
                                      ref={usernameRef}
                                      value={field.state.value}
                                      onChangeText={field.handleChange}
                                      onBlur={() => handleFieldBlur(field)}
                                      className="text-md text-white"
                                      placeholder={t(
                                        "auth.login.usernamePlaceholder",
                                      )}
                                      autoCapitalize="none"
                                      textContentType="username"
                                      returnKeyType="next"
                                      onSubmitEditing={() =>
                                        passwordRef.current?.focus()
                                      }
                                    />
                                  </Input>
                                  <FieldError field={field} />
                                </FormControl>
                              )}
                            </form.Field>
                          )}
                          <form.Field name="password">
                            {(field) => (
                              <FormControl
                                isInvalid={showFieldError(field)}
                                size="md"
                                isDisabled={false}
                                isReadOnly={false}
                                isRequired={false}
                                className="my-2"
                              >
                                <Input className="border border-primary-600 bg-primary-600 data-[focus=true]:border-emerald-500 data-[invalid=true]:border-red-500 rounded-md px-6 py-2">
                                  <InputField
                                    disableFullscreenUI
                                    ref={passwordRef}
                                    value={field.state.value}
                                    onChangeText={field.handleChange}
                                    onBlur={() => handleFieldBlur(field)}
                                    className="text-md text-white"
                                    placeholder={
                                      method === "apiKey" &&
                                      usesSubsonicAuthType(type)
                                        ? t("auth.login.apiKeyPlaceholder")
                                        : t("auth.login.passwordPlaceholder")
                                    }
                                    secureTextEntry={!showPassword}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    textContentType={
                                      method === "apiKey" &&
                                      usesSubsonicAuthType(type)
                                        ? "none"
                                        : "password"
                                    }
                                    returnKeyType="go"
                                    onSubmitEditing={() => form.handleSubmit()}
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
                          </form.Field>
                          <Checkbox
                            value="save-credentials"
                            isChecked={saveCredentials}
                            onChange={setSaveCredentials}
                            className="my-2"
                          >
                            <CheckboxIndicator className="border-primary-100 data-[checked=true]:bg-emerald-500 data-[checked=true]:border-emerald-500">
                              <CheckboxIcon as={CheckIcon} />
                            </CheckboxIndicator>
                            <CheckboxLabel className="text-primary-100">
                              {t("auth.login.saveCredentials")}
                            </CheckboxLabel>
                          </Checkbox>
                          {method === "password" &&
                            usesSubsonicAuthType(type) && (
                              <FadeOutScaleDown
                                onPress={() =>
                                  form.setFieldValue("authMethod", "apiKey")
                                }
                                className="my-2 self-start"
                              >
                                <Text className="text-emerald-500 text-sm font-bold">
                                  {t("auth.login.apiKeyUse")}
                                </Text>
                              </FadeOutScaleDown>
                            )}
                        </>
                      )
                    }
                  </form.Subscribe>
                  {/* The section itself is cross-platform now that it holds the
                      fallback URL; the client certificate stays gated on
                      Android + the native trust module, and on speaking HTTP at
                      all — SMB's handshake has no TLS layer to present one to. */}
                  <AdvancedSettingsSection>
                    {usesSubsonicAuthType(type) && (
                      <form.Subscribe
                        selector={(state) => state.values.authMethod}
                      >
                        {(method) => (
                          <form.Field name="oidcIssuer">
                            {(issuerField) => (
                              <form.Field name="oidcClientId">
                                {(clientIdField) => (
                                  <SingleSignOnField
                                    enabled={method === "oidc"}
                                    onToggle={(on) => {
                                      setSsoTouched(true);
                                      form.setFieldValue(
                                        "authMethod",
                                        on ? "oidc" : "password",
                                      );
                                    }}
                                    issuerField={issuerField}
                                    clientIdField={clientIdField}
                                  />
                                )}
                              </form.Field>
                            )}
                          </form.Field>
                        )}
                      </form.Subscribe>
                    )}
                    <form.Field name="fallbackUrl">
                      {(field) => (
                        <FallbackUrlField
                          field={field}
                          protocols={protocolsForServerType(type)}
                          placeholder={
                            type === "smb"
                              ? t("auth.login.smbFallbackUrlPlaceholder")
                              : t("auth.login.fallbackUrlPlaceholder")
                          }
                        />
                      )}
                    </form.Field>
                    {speaksHttpType(type) && (
                      <form.Field name="headers">
                        {(field) => (
                          <CustomHeadersField
                            value={field.state.value}
                            onChange={field.handleChange}
                          />
                        )}
                      </form.Field>
                    )}
                    {speaksHttpType(type) &&
                      Platform.OS === "android" &&
                      isSslTrustAvailable() && (
                        <form.Field name="mtlsAlias">
                          {(field) => (
                            <form.Subscribe
                              selector={(state) => state.values.url}
                            >
                              {(url) => (
                                <ClientCertificateField
                                  value={field.state.value || undefined}
                                  host={hostnameFromUrl(url ?? "")}
                                  onChange={(alias) =>
                                    field.handleChange(alias ?? "")
                                  }
                                />
                              )}
                            </form.Subscribe>
                          )}
                        </form.Field>
                      )}
                    {/* Subsonic auth mechanism — meaningless for Jellyfin
                        (access token) and for WebDAV/SMB shares, which
                        authenticate against the share itself. */}
                    {usesSubsonicAuthType(type) && (
                      <form.Subscribe
                        selector={(state) => state.values.authMethod}
                      >
                        {(method) =>
                          method !== "password" ? null : (
                            <form.Field name="plainPasswordAuth">
                              {(field) => (
                                <PlainPasswordAuthField
                                  value={field.state.value}
                                  onChange={field.handleChange}
                                />
                              )}
                            </form.Field>
                          )
                        }
                      </form.Subscribe>
                    )}
                  </AdvancedSettingsSection>
                </>
              )
            }
          </form.Subscribe>
          <form.Subscribe
            selector={(state) =>
              [
                state.isSubmitting,
                state.values.authMethod === "oidc" &&
                  usesSubsonicAuthType(state.values.type),
              ] as const
            }
          >
            {([isSubmitting, sso]) => (
              <FadeOutScaleDown
                onPress={() => {
                  // Local logins have no credentials to edit and the saved
                  // folders pre-fill `paths`, so the form is never dirty on
                  // re-login; gate them on type instead. Remote servers keep
                  // the dirty guard.
                  // An SSO sign-in has nothing to type, so it's never dirty
                  // either.
                  const { isDirty, values } = form.state;
                  if (isDirty || values.type === "local" || sso)
                    form.handleSubmit();
                }}
                disabled={isSubmitting}
                className="items-center justify-center py-3 px-8 border border-emerald-500 bg-emerald-500 rounded-full ml-4 mt-4"
              >
                {isSubmitting ? (
                  <Spinner color={primary800} />
                ) : (
                  <Text className="text-primary-800 font-bold text-lg">
                    {sso ? t("auth.login.ssoSignIn") : t("auth.login.login")}
                  </Text>
                )}
              </FadeOutScaleDown>
            )}
          </form.Subscribe>
          <form.Subscribe selector={(state) => state.values.type}>
            {(type) => {
              if (type === "navidrome")
                return (
                  <>
                    <FadeOutScaleDown
                      onPress={handleDemoModePress}
                      className="mt-12"
                    >
                      <Text className="text-primary-100 text-center text-sm">
                        {t("auth.login.demo")}
                      </Text>
                    </FadeOutScaleDown>
                    <FadeOutScaleDown
                      onPress={handleNavidromeSetupHelpPress}
                      className="mt-4"
                    >
                      <Text className="text-primary-100 text-center text-sm">
                        {t("auth.login.navidromeSetupHelp")}
                      </Text>
                    </FadeOutScaleDown>
                  </>
                );
              if (type === "jellyfin")
                return (
                  <FadeOutScaleDown
                    onPress={handleJellyfinSetupHelpPress}
                    className="mt-12"
                  >
                    <Text className="text-primary-100 text-center text-sm">
                      {t("auth.login.jellyfinSetupHelp")}
                    </Text>
                  </FadeOutScaleDown>
                );
              if (type === "local")
                return (
                  <FadeOutScaleDown
                    onPress={() => setShowLocalInfo(true)}
                    className="mt-12"
                  >
                    <Text className="text-primary-100 text-center text-sm">
                      {t("auth.login.localSetupHelp")}
                    </Text>
                  </FadeOutScaleDown>
                );
              return null;
            }}
          </form.Subscribe>
        </Box>
      </KeyboardAwareScrollView>
      <LocalLibraryInfoDialog
        isOpen={showLocalInfo}
        onClose={() => setShowLocalInfo(false)}
      />
      <CertificateTrustDialog
        isOpen={sslPromptUrl != null}
        url={sslPromptUrl}
        onClose={() => setSslPromptUrl(null)}
        onTrusted={async (hostname, fingerprint) => {
          await trustCertificate(hostname, fingerprint);
          // iOS: (re)start the loopback proxy so AVPlayer can reach the now
          // trusted host. No-op on Android, where trust is global.
          await syncSslProxy();
          setSslPromptUrl(null);
          setTrustCount((count) => count + 1);
          // Retry the login now that the certificate is trusted.
          form.handleSubmit();
        }}
      />
    </Box>
  );
}
