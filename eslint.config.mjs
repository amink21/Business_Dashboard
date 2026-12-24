import nextVitals from 'eslint-config-next/core-web-vitals';

const config = [
  { ignores: ['.next/**', 'node_modules/**', '.agents/**', '.claude/**', '.codex/**'] },
  ...nextVitals,
  {
    rules: {
      // New in the Next 16 preset: performance and style advice, not bugs. The
      // patterns they flag here (starting an animation, reading ?tab= after
      // load) are deliberate.
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/refs': 'off',
      // Signing out has to be a full page load, to drop the sheet data in memory.
      '@next/next/no-location-assign-relative-destination': 'off',
    },
  },
];

export default config;
