export default function babelConfig(api: { cache: (forever: boolean) => void }) {
  api.cache(true);
  return {
    presets: ["babel-preset-expo"],
    // Before React Compiler, which is in the preset and would otherwise see Lingui's macros instead of
    // ordinary code.
    plugins: ["@lingui/babel-plugin-lingui-macro"],
  };
}
