import { type Href, router } from 'expo-router';

// Goes to the previous page, or to the fallback page (Events) if this page was opened directly
export function goBack(fallback: Href = '/events') {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
