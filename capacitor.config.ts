import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.acesfl.app',
  appName: 'AcesFL',
  webDir: 'dist',
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#320042',
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_acesfl',
      iconColor: '#00FF87',
    },
  },
}

export default config
