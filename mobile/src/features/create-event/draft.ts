// "Save as Draft & Exit" keeps the form in memory only. It survives leaving and re-opening this screen, but NOT an
// app restart or a browser reload, and it is never sent to the server. The UI says so wherever a draft is mentioned.
import type { FormState } from './form';

let saved: FormState | null = null;

export function saveDraft(form: FormState): void {
  saved = { ...form, invites: [...form.invites], bring: [...form.bring] };
}

export function loadDraft(): FormState | null {
  return saved;
}

export function clearDraft(): void {
  saved = null;
}
