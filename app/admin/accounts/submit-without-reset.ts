import { startTransition, type FormEvent } from "react";

// React resets a form after its action runs, which leaves controlled radio
// buttons and checkboxes showing something other than what was chosen. Use as
// onSubmit, next to the form's action (which still covers a page that hasn't
// finished loading).
export function submitWithoutReset(action: (formData: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => action(formData));
  };
}
