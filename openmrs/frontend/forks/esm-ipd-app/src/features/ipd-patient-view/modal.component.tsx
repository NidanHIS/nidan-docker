import React, { useEffect, useRef } from 'react';

interface Props {
  label: string;
  className: string;
  onDismiss: () => void;
  children: React.ReactNode;
}

/** A centred pop-up over the whole screen. The browser keeps focus inside; Esc or a click outside dismisses. */
const Modal: React.FC<Props> = ({ label, className, onDismiss, children }) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) {
      el.showModal();
      el.focus();
    }
  }, []);
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={className}
      aria-label={label}
      onKeyDown={(e) => {
        // Chrome closes a dialog on repeated Esc even when onCancel says no, which would lose an unsaved note
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onDismiss();
      }}
      onCancel={(e) => {
        e.preventDefault();
        onDismiss();
      }}
      onMouseDown={(e) => e.target === e.currentTarget && onDismiss()}
    >
      {children}
    </dialog>
  );
};

export default Modal;
