// Centered dialog with a dimmed backdrop; clicking outside closes it.
function Modal({ onClose, children }) {
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">{children}</div>
    </div>
  );
}

export default Modal;
