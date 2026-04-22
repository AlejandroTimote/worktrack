import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.worktrack.app',
  appName: 'WorkTrack',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    // En desarrollo local: descomenta la siguiente línea con tu IP
    // url: 'http://192.168.x.x:5173',
    // cleartext: true,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      backgroundColor: '#2563eb',
      showSpinner: false,
    },
    Geolocation: {
      // iOS: el mensaje de solicitud de permiso se configura en Info.plist
    },
  },
  ios: {
    contentInset: 'always',
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
}

export default config
