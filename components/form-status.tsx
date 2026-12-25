import { AlertIcon, CheckIcon, SpinnerIcon } from "./icons";

// Error / success messages shown under a form
export function FormMessage({ error, success }: { error?: string; success?: string }) {
  if (error) {
    return (
      <p role="alert" className="alert alert-error">
        <AlertIcon className="mt-0.5 size-4 shrink-0" />
        <span>{error}</span>
      </p>
    );
  }
  if (success) {
    return (
      <p role="status" className="alert alert-success">
        <CheckIcon className="mt-0.5 size-4 shrink-0" />
        <span className="break-words">{success}</span>
      </p>
    );
  }
  return null;
}

// Submit button with a spinner while the action runs
export function SubmitButton({
  pending,
  disabled = false,
  label,
  pendingLabel = "Saving...",
  className = "btn btn-primary",
  onClick,
}: {
  pending: boolean;
  disabled?: boolean;
  label: string;
  pendingLabel?: string;
  className?: string;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
}) {
  return (
    <button disabled={pending || disabled} onClick={onClick} className={className}>
      {pending && <SpinnerIcon />}
      {pending ? pendingLabel : label}
    </button>
  );
}
