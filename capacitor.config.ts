import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.snooker.mobile',
  appName: 'Pro Snooker',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#090d16',
  },
};

export default config;
