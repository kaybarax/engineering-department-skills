// Copy to .railway/railway.ts. Change the project and service names. Only one authoring file may exist in .railway/.
import { defineRailway, image, postgres, preserve, project, service } from "railway/iac";

// Set by deploy-railway.yml from the digest that build-image.yml produced. Never a tag.
const imageRef = process.env.IMAGE_REF ?? "";
if (!/^[^@\s]+@sha256:[0-9a-f]{64}$/.test(imageRef)) {
  throw new Error("IMAGE_REF must be <repository>@sha256:<digest>");
}

export default defineRailway((ctx) => {
  const production = ctx.isEnvironment("production");
  const db = postgres("postgres");

  const api = service("api", {
    source: image(imageRef, { autoUpdates: { type: "disabled" } }),
    healthcheck: "/health/ready",
    healthcheckTimeout: 60,
    deploy: { restartPolicyType: "ON_FAILURE", restartPolicyMaxRetries: 3 },
    replicas: production ? 2 : 1,
    env: {
      APP_ENV: production ? "production" : "staging",
      PORT: "3001",
      // DATABASE_URL is the private connection; DATABASE_PUBLIC_URL exists only while public access is on.
      DATABASE_URL: db.env.DATABASE_URL,
      AUTH_JWKS_URL: preserve(), // set in Railway, not in Git
    },
  });

  return project("my-project", { resources: [db, api] });
});
