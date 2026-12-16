"use client";

import { useMemo, useState } from "react";

import { usePwa } from "@/components/pwa-provider";
import {
  Alert,
  Button,
  Dialog,
  Field,
  Kbd,
  Select,
  Switch,
  TextInput,
} from "@/components/ui/primitives";
import { setPreferences, usePreferences } from "@/lib/preferences";
import { trpc } from "@/lib/trpc";

const ONBOARDING_KEY = "pear.onboarding.done";

function timezoneOptions(current: string): string[] {
  const supported =
    typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const values = supported.length > 0 ? [...supported] : [current, "UTC", "Europe/Moscow"];
  return values.includes(current) ? values : [current, ...values];
}

/**
 * First-run wizard: identity, timezone, notification level and presentation.
 * It is client-only on purpose — the "seen" flag is per device.
 */
export function OnboardingDialog({
  user,
  onComplete,
  onOpenNotifications,
}: {
  user: {
    displayName: string | null;
    name: string;
    image: string | null;
    timezone: string;
    locale: string;
  };
  onComplete: () => void;
  onOpenNotifications: () => void;
}) {
  const utils = trpc.useUtils();
  const preferences = usePreferences();
  const { canInstall, install } = usePwa();
  const [open, setOpen] = useState(() => {
    if (typeof window === "undefined") {
      return false;
    }
    try {
      return window.localStorage.getItem(ONBOARDING_KEY) !== "1";
    } catch {
      return false;
    }
  });
  const [step, setStep] = useState(0);
  const [displayName, setDisplayName] = useState(user.displayName ?? user.name);
  const [image, setImage] = useState(user.image ?? "");
  const [timezone, setTimezone] = useState(user.timezone);
  const [level, setLevel] = useState<"ALL" | "MENTIONS" | "MUTE">("ALL");
  const [error, setError] = useState<string | null>(null);

  const zones = useMemo(() => timezoneOptions(user.timezone), [user.timezone]);

  const updateProfile = trpc.profile.update.useMutation();
  const updateSettings = trpc.notifications.updateSettings.useMutation();
  const saving = updateProfile.isPending || updateSettings.isPending;

  function finish(options?: { openNotifications?: boolean }) {
    setError(null);
    if (displayName.trim().length < 2) {
      setError("Имя должно быть не короче 2 символов");
      setStep(0);
      return;
    }

    updateProfile.mutate(
      {
        displayName: displayName.trim(),
        image: image.trim() ? image.trim() : null,
        timezone,
        locale: user.locale === "en" ? "en" : "ru",
      },
      {
        onSuccess: async () => {
          try {
            await updateSettings.mutateAsync({ level });
          } catch {
            // Notification defaults are optional; the profile still saved.
          }
          try {
            window.localStorage.setItem(ONBOARDING_KEY, "1");
          } catch {
            // Ignore storage errors.
          }
          await utils.workspace.overview.invalidate();
          setOpen(false);
          onComplete();
          if (options?.openNotifications) {
            onOpenNotifications();
          }
        },
        onError: (mutationError) => setError(mutationError.message),
      },
    );
  }

  function skip() {
    try {
      window.localStorage.setItem(ONBOARDING_KEY, "1");
    } catch {
      // Ignore.
    }
    setOpen(false);
    onComplete();
  }

  const steps = ["Имя", "Время", "Оповещения"];

  return (
    <Dialog
      description="Можно изменить позже в профиле. Все даты хранятся в UTC и показываются в вашей зоне."
      onClose={skip}
      open={open}
      title="Настройка терминала"
    >
      <div className="flex flex-col gap-4">
        <ol className="flex items-center gap-2" aria-label="Шаги настройки">
          {steps.map((label, index) => (
            <li
              className={
                index === step
                  ? "flex-1 border-t-2 border-phosphor pt-1.5 font-mono text-[9px] uppercase tracking-[0.18em] text-phosphor"
                  : index < step
                    ? "flex-1 border-t-2 border-patina pt-1.5 font-mono text-[9px] uppercase tracking-[0.18em] text-patina"
                    : "flex-1 border-t-2 border-olive-700 pt-1.5 font-mono text-[9px] uppercase tracking-[0.18em] text-paper-dim"
              }
              key={label}
            >
              {String(index + 1).padStart(2, "0")} · {label}
            </li>
          ))}
        </ol>

        {error ? <Alert>{error}</Alert> : null}

        {step === 0 ? (
          <div className="flex flex-col gap-3">
            <Field
              hint="Так вас увидят в чатах и упоминаниях."
              htmlFor="onboarding-name"
              label="Отображаемое имя"
            >
              <TextInput
                id="onboarding-name"
                maxLength={64}
                onChange={(event) => setDisplayName(event.target.value)}
                value={displayName}
              />
            </Field>
            <Field
              hint="Публичный URL изображения. Загрузка аватара появится позже."
              htmlFor="onboarding-avatar"
              label="Аватар"
            >
              <TextInput
                id="onboarding-avatar"
                onChange={(event) => setImage(event.target.value)}
                placeholder="https://…"
                value={image}
              />
            </Field>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="flex flex-col gap-3">
            <Field
              hint="Влияет на отложенные сообщения, напоминания и все подписи времени."
              htmlFor="onboarding-timezone"
              label="Часовая зона"
            >
              <Select
                id="onboarding-timezone"
                onChange={(event) => setTimezone(event.target.value)}
                value={timezone}
              >
                {zones.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </Select>
            </Field>
            <p className="border border-olive-700/60 bg-olive-950/40 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-paper-dim">
              Сейчас:{" "}
              {new Intl.DateTimeFormat("ru-RU", {
                dateStyle: "full",
                timeStyle: "short",
                timeZone: timezone,
              }).format(new Date())}
            </p>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col gap-4">
            <Field
              hint="Можно переопределить для каждого чата."
              htmlFor="onboarding-level"
              label="Уровень уведомлений"
            >
              <Select
                id="onboarding-level"
                onChange={(event) => setLevel(event.target.value as "ALL" | "MENTIONS" | "MUTE")}
                value={level}
              >
                <option value="ALL">Все сообщения</option>
                <option value="MENTIONS">Только упоминания и ответы</option>
                <option value="MUTE">Без уведомлений</option>
              </Select>
            </Field>

            <div className="flex flex-col gap-3 border-t border-olive-700/70 pt-3">
              <Switch
                checked={preferences.sound}
                description="Короткие синтезированные сигналы отправки и упоминаний."
                label="Звуки интерфейса"
                onChange={(checked) => setPreferences({ sound: checked })}
              />
              <Switch
                checked={preferences.motion === "reduced"}
                description="Убирает анимации и переходы. Полезно при вестибулярных расстройствах."
                label="Меньше анимации"
                onChange={(checked) => setPreferences({ motion: checked ? "reduced" : "full" })}
              />
              {canInstall ? (
                <Button onClick={() => void install()} variant="primary">
                  Установить приложение
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-olive-700/70 pt-3">
          <button
            className="font-mono text-[10px] uppercase tracking-[0.16em] text-paper-dim hover:text-phosphor focus-ring"
            onClick={skip}
            type="button"
          >
            Пропустить
          </button>
          <div className="flex items-center gap-2">
            {step > 0 ? (
              <Button onClick={() => setStep((value) => value - 1)} variant="ghost">
                Назад
              </Button>
            ) : null}
            {step < steps.length - 1 ? (
              <Button onClick={() => setStep((value) => value + 1)} variant="primary">
                Далее <Kbd>→</Kbd>
              </Button>
            ) : (
              <Button
                disabled={saving}
                onClick={() => finish({ openNotifications: level !== "MUTE" })}
                variant="primary"
              >
                {saving ? "Сохраняем…" : "Готово"}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
