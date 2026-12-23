import { useEffect, useRef } from 'react';
import { Check, Coffee, Minus, Monitor, Moon, Plus, Sun } from 'lucide-react';
import {
  MAX_FONT_SIZE,
  MEASURE_OPTIONS,
  MIN_FONT_SIZE,
  type ReaderSettings,
  type ThemePreference,
} from '../hooks/useSettings';

interface SettingsPopoverProps {
  open: boolean;
  onClose: () => void;
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
  isPdf: boolean;
}

const THEMES: Array<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Светлая', icon: Sun },
  { value: 'sepia', label: 'Сепия', icon: Coffee },
  { value: 'dark', label: 'Тёмная', icon: Moon },
  { value: 'system', label: 'Система', icon: Monitor },
];

export function SettingsPopover({ open, onClose, settings, onChange, isPdf }: SettingsPopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (target.closest('[data-settings-toggle]')) return;
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const changeFontSize = (delta: number) => {
    const next = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, settings.fontSize + delta));
    if (next !== settings.fontSize) onChange({ fontSize: next });
  };

  return (
    <div ref={panelRef} className="settings-popover" role="dialog" aria-label="Настройки чтения">
      <div className="settings-section">
        <div className="settings-label" id="settings-theme-label">
          Оформление
        </div>
        <div className="theme-grid" role="group" aria-labelledby="settings-theme-label">
          {THEMES.map(({ value, label, icon: Icon }) => {
            const active = settings.theme === value;
            return (
              <button
                key={value}
                type="button"
                className={`theme-option${active ? ' is-active' : ''}`}
                onClick={() => onChange({ theme: value })}
                aria-pressed={active}
              >
                <span className="theme-swatch" data-swatch={value}>
                  <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {isPdf ? (
        <p className="settings-note">PDF-страницы всегда вписываются по ширине — размер текста и ширина колонки к ним не применяются.</p>
      ) : (
        <>
          <div className="settings-section">
            <div className="settings-label" id="settings-size-label">
              Размер текста
            </div>
            <div className="font-size-control" role="group" aria-labelledby="settings-size-label">
              <button
                type="button"
                className="settings-step"
                onClick={() => changeFontSize(-1)}
                disabled={settings.fontSize <= MIN_FONT_SIZE}
                aria-label="Уменьшить шрифт"
              >
                <Minus size={15} strokeWidth={2} aria-hidden="true" />
              </button>
              <span className="font-size-value" aria-live="polite">
                {settings.fontSize} px
              </span>
              <button
                type="button"
                className="settings-step"
                onClick={() => changeFontSize(1)}
                disabled={settings.fontSize >= MAX_FONT_SIZE}
                aria-label="Увеличить шрифт"
              >
                <Plus size={15} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="settings-section">
            <div className="settings-label" id="settings-measure-label">
              Ширина колонки
            </div>
            <div className="measure-options" role="group" aria-labelledby="settings-measure-label">
              {MEASURE_OPTIONS.map((option) => {
                const active = settings.measure === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    className={`measure-option${active ? ' is-active' : ''}`}
                    onClick={() => onChange({ measure: option.value })}
                    aria-pressed={active}
                  >
                    {active ? <Check size={13} strokeWidth={2.2} aria-hidden="true" /> : null}
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
