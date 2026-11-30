// Google Antigravity: the manifest its marketplace lists. It takes precedence over the root plugin.json there.
// https://antigravity.google/docs/build-plugins.md
const SCHEMA = 'https://antigravity.google/schemas/v1/plugin.json';

export default {
  id: 'antigravity',
  pluginFiles(pack, meta) {
    const json = {
      $schema: SCHEMA,
      name: pack.name,
      displayName: pack.displayName,
      version: meta.version,
      description: pack.description,
      suggestedPrompts: [...pack.prompts],
      author: { ...meta.author },
      homepage: meta.homepage,
      repository: meta.repository,
      license: meta.license,
      keywords: [...pack.keywords],
    };
    if (meta.hasIcon) json.logo = 'assets/icon.png';
    return [{ path: '.antigravity-plugin/plugin.json', json }];
  },
  repoFiles() { return []; },
};
