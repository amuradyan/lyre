import { useEffect } from 'react';

const send = (...args) => window.gtag?.(...args);

export const trackEvent = (name, params = {}) => send('event', name, params);

export const trackPageView = (path, title) => {
  const page = {
    page_location: `${window.location.origin}${path}`,
    page_title: title
  };

  send('set', page);
  send('event', 'page_view', page);
};

export const trackPlay = (block) => trackEvent('code_play', { block });

export const usePageView = (path, title) => {
  useEffect(() => {
    if (path) trackPageView(path, title);
  }, [path, title]);
};
