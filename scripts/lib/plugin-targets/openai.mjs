// OpenAI directory (ChatGPT and Codex): presentation data inside the Agent Plugins manifest.
// Not a target of its own: it adds one namespace to the "extensions" of plugin.json.
// https://developers.openai.com/plugins/build/plugins.md and /plugins/deploy/submission.md
const ICON = './assets/icon.png';

export default {
  namespace: 'com.openai',
  extension(pack, meta) {
    const presentation = {
      displayName: pack.displayName,
      shortDescription: pack.tagline,
      longDescription: [
        pack.description,
        'For developers who work with a coding agent in a new or existing project.',
        `Skills in this plugin: ${pack.skills.join(', ')}.`,
        'Instructions and helper scripts only: no MCP server, no hooks. The agent runs scripts and commands on your machine with your permission.',
      ].join('\n\n'),
      developerName: meta.author.name,
      category: 'Developer Tools',
      capabilities: ['Read', 'Write'],
      websiteURL: meta.homepage,
      supportURL: meta.supportUrl,
      defaultPrompt: [...pack.prompts],
    };
    if (meta.privacyPolicyUrl) presentation.privacyPolicyURL = meta.privacyPolicyUrl;
    // No termsOfServiceURL: optional for a plugin with skills only, and there is no such document.
    if (meta.hasIcon) Object.assign(presentation, { composerIcon: ICON, logo: ICON });
    return { interface: presentation };
  },
};
