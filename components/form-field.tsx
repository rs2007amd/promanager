import type { InputHTMLAttributes } from "react";

type Option = string | { value: string; label: string };

type Props = {
  label: string;
  name: string;
  type?: string;
  step?: string;
  defaultValue?: string;
  errors?: string[];
  options?: readonly Option[];
  required?: boolean;
  placeholder?: string;
  hint?: string;
  autoComplete?: string;
} & Pick<InputHTMLAttributes<HTMLInputElement>, "pattern" | "onChange" | "onBlur" | "onInvalid">;

export function FormField({
  label,
  name,
  type = "text",
  step,
  defaultValue,
  errors,
  options,
  required = true,
  placeholder,
  hint,
  autoComplete,
  ...inputProps
}: Props) {
  const id = `field-${name}`;
  const invalid = errors && errors.length > 0 ? true : undefined;
  const describedBy = [invalid && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined;

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="label">
        {label}
        {!required && <span className="ml-1 font-normal text-muted">(optional)</span>}
      </label>
      {options ? (
        <select
          id={id}
          name={name}
          defaultValue={defaultValue}
          required={required}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          className="input"
        >
          {options.map((o) => {
            const value = typeof o === "string" ? o : o.value;
            const text = typeof o === "string" ? o : o.label;
            return (
              <option key={value} value={value}>
                {text}
              </option>
            );
          })}
        </select>
      ) : (
        <input
          id={id}
          name={name}
          type={type}
          step={step}
          defaultValue={defaultValue}
          required={required}
          placeholder={placeholder}
          autoComplete={autoComplete}
          {...inputProps}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          className="input"
        />
      )}
      {hint && !invalid && (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      )}
      {invalid && (
        <div id={`${id}-error`} className="space-y-0.5">
          {errors!.map((e) => (
            <p key={e} className="field-error">
              {e}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
