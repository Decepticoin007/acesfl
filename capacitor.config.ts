import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.acesfl.app',
  appName: 'AcesFL',
  webDir: 'dist',
  server: {
    url: 'https://fpl-command-e9w6.vercel.app',
    cleartext: false,
    allowNavigation: ['fpl-command-e9w6.vercel.app'],
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#320042',
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
}

export default config
