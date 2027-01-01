// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
} from '@oxidal/design-system/components/dialog';

/** Shared modal adjustment surface. Radix modality keeps focus and touch events
 * inside the panel; the instrument stays visible behind it. */
export function AdjustmentDialog({
  title,
  description,
  onCancel,
  children,
  className = '',
  style,
  sideSheet = false,
  returnFocus,
  initialFocus,
}: {
  title: string;
  /** One quiet line under the title saying what the dialog is for. */
  description?: string;
  onCancel: () => void;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** A full-height phone sheet, centered on tablets and right-aligned on desktop. */
  sideSheet?: boolean;
  /** Where focus goes on close, when not back to what opened the dialog. */
  returnFocus?: () => HTMLElement | null;
  /** A useful first control, when the dialog should not start on its title. */
  initialFocus?: () => HTMLElement | null;
}) {
  const [dialog, setDialog] = useState<HTMLDivElement | null>(null);
  const previous = useRef(document.activeElement as HTMLElement | null);
  const cancel = useRef(onCancel);
  useEffect(() => {
    cancel.current = onCancel;
  }, [onCancel]);
  useLayoutEffect(() => {
    if (!dialog) return;
    // Do not focus a number input automatically: Safari would open the keyboard
    // and zoom before the player chooses exact entry.
    const viewport = window.visualViewport;
    const fit = () => {
      // WebKit can report the previous visual viewport during window resize.
      const height = Math.min(
        viewport?.height ?? window.innerHeight,
        window.innerHeight,
      );
      const offset = Math.max(
        0,
        Math.min(viewport?.offsetTop ?? 0, window.innerHeight - height),
      );
      dialog.style.setProperty('--adjustment-offset', `${offset}px`);
      dialog.style.setProperty('--adjustment-sheet-height', `${height}px`);
      dialog.style.setProperty(
        '--adjustment-height',
        `${Math.max(80, height - 16)}px`,
      );
      dialog.style.setProperty(
        '--adjustment-bottom',
        `${Math.max(8, window.innerHeight - height - offset + 8)}px`,
      );
      dialog.style.setProperty('--adjustment-top', `${offset + height / 2}px`);
    };
    fit();
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    window.addEventListener('resize', fit);
    return () => {
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      window.removeEventListener('resize', fit);
    };
  }, [dialog]);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) cancel.current();
      }}
    >
      <DialogContent
        ref={setDialog}
        className={`bottom-auto max-h-[min(calc(100dvh-1rem),var(--adjustment-height,100dvh))] transform-none ${sideSheet ? 'max-[599px]:top-[var(--adjustment-offset,0px)]! max-[599px]:left-0 max-[599px]:h-[var(--adjustment-sheet-height,100dvh)] max-[599px]:max-h-[var(--adjustment-sheet-height,100dvh)]! max-[599px]:w-full max-[599px]:max-w-none max-[599px]:translate-none max-[599px]:rounded-none max-[599px]:border-0 max-[599px]:pt-[env(safe-area-inset-top)] max-[599px]:pb-[env(safe-area-inset-bottom)] min-[600px]:max-w-xl lg:top-0! lg:right-0 lg:left-auto lg:h-dvh lg:max-h-dvh! lg:w-[26rem] lg:translate-none lg:rounded-none' : ''} ${className}`}
        style={{
          ...style,
          top: 'min(var(--adjustment-top, 50dvh), calc(100dvh - min(var(--adjustment-height, 100dvh), calc(100dvh - 1rem)) / 2 - 0.5rem))',
        }}
        {...(description ? {} : { 'aria-describedby': undefined })}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const content = event.currentTarget as HTMLElement | null;
          (
            initialFocus?.() ?? content?.querySelector<HTMLElement>('h2')
          )?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          (returnFocus?.() ?? previous.current)?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader
          title={title}
          description={description}
          closeLabel="Close dialog"
        />
        <DialogBody className="min-h-0 [&_[data-slot=dialog-footer]]:sticky [&_[data-slot=dialog-footer]]:bottom-0 [&_[data-slot=dialog-footer]]:z-10 [&_[data-slot=dialog-footer]]:bg-raised [&_[data-slot=dialog-footer]]:px-0">
          {children}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
