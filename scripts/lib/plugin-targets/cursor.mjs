// Cursor: plugin manifest (logo) and the marketplace file of a repository with several plugins.
// https://cursor.com/docs/reference/plugins.md
export default {
  id: 'cursor',
  pluginFiles(pack, meta) {
    const json = {
      name: pack.name,
      version: meta.version,
      description: pack.description,
      author: { name: meta.author.name },
      homepage: meta.homepage,
      repository: meta.repository,
      license: meta.license,
      keywords: [...pack.keywords],
    };
    if (meta.hasIcon) json.logo = 'assets/icon.png';
    return [{ path: '.cursor-plugin/plugin.json', json }];
  },
  repoFiles(packs, meta) {
    const { name, description, owner } = meta.marketplace;
    return [{
      path: '.cursor-plugin/marketplace.json',
      json: {
        name,
        owner: { ...owner },
        metadata: { description, version: meta.version },
        plugins: packs.map((p) => ({ name: p.name, source: `plugins/${p.name}`, description: p.description })),
      },
    }];
  },
};
