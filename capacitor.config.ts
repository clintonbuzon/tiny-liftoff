import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.clintonbuzon.tinyliftoff',
  appName: 'Tiny Liftoff',
  webDir: 'dist',
  android: {
    backgroundColor: '#050814',
    allowMixedContent: false,
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
