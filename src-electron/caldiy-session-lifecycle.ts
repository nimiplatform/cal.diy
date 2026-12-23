export interface CalDiySessionLifecycleOptions {
  readonly onClearCredentials?: () => Promise<void> | void;
  readonly resetRenderer: () => void;
}

export interface CalDiySessionLifecycleController {
  readonly onSessionInvalidated: () => void;
}

export function createCalDiySessionLifecycleHandlers(
  options: CalDiySessionLifecycleOptions,
): CalDiySessionLifecycleController {
  return {
    onSessionInvalidated(): void {
      void Promise.resolve(options.onClearCredentials?.()).finally(() => {
        options.resetRenderer();
      });
    },
  };
}
