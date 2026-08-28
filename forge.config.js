module.exports = {
  packagerConfig: {
    asar: true,
    appBundleId: 'com.cantsub.app',
    // Seal the complete app bundle for local/test distribution. A Developer
    // ID identity and notarization credentials can replace this for production.
    osxSign: {
      identity: '-',
    },
    // Uncomment after adding an icns asset:
    // icon: 'assets/icon',
  },
  rebuildConfig: {},
  makers: [
    {
      name: '@electron-forge/maker-dmg',
      config: {
        name: 'CantSub',
        format: 'ULFO',
      },
    },
    {
      name: '@electron-forge/maker-zip',
      platforms: ['darwin'],
    },
  ],
  plugins: [
    {
      name: '@electron-forge/plugin-vite',
      config: {
        build: [
          {
            entry: 'electron/main.js',
            config: 'vite.main.config.js',
            target: 'main',
          },
          {
            entry: 'electron/preload.js',
            config: 'vite.preload.config.js',
            target: 'preload',
          },
        ],
        renderer: [
          {
            name: 'main_window',
            config: 'vite.config.js',
          },
        ],
      },
    },
  ],
};
