import { useEffect, useRef, type ReactNode } from 'react';

interface DialogProps {
  label: string;
  children: ReactNode;
  onClose?: () => void;
  drawer?: boolean;
}

export function Dialog({ label, children, onClose, drawer }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={ref} aria-label={label}
      className={drawer ? 'overlay drawer' : 'overlay'}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose?.();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}>
      {children}
    </dialog>
  );
}
