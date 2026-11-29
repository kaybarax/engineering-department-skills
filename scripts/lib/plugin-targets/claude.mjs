// Claude Code and the Anthropic directory: plugin manifest and repository marketplace.
// https://code.claude.com/docs/en/plugins/manifest-reference.md and marketplace-reference.md
export default {
  id: 'claude',
  pluginFiles(pack, meta) {
    const json = {
      name: pack.name,
      displayName: pack.displayName,
      version: meta.version,
      description: pack.description,
      author: { ...meta.author },
      homepage: meta.homepage,
      repository: meta.repository,
      license: meta.license,
      keywords: [...pack.keywords],
      supportUrl: meta.supportUrl,
    };
    if (meta.privacyPolicyUrl) json.privacyPolicyUrl = meta.privacyPolicyUrl;
    if (meta.hasIcon) json.icon = './assets/icon.png';
    return [{ path: '.claude-plugin/plugin.json', json }];
  },
  repoFiles(packs, meta) {
    const { name, description, owner } = meta.marketplace;
    return [{
      path: '.claude-plugin/marketplace.json',
      json: {
        name,
        description,
        owner: { ...owner },
        // No version here: the version in each plugin manifest wins.
        plugins: packs.map((p) => ({ name: p.name, source: `./plugins/${p.name}`, description: p.description, category: meta.category })),
      },
    }];
  },
};
