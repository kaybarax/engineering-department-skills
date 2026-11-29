// Load before any application module (see SKILL.md for the ESM command).
// NodeSDK reads the standard variables: OTEL_SDK_DISABLED, OTEL_SERVICE_NAME,
// OTEL_EXPORTER_OTLP_ENDPOINT, OTEL_TRACES_SAMPLER. W3C trace context is the default propagator.
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { NodeSDK } from '@opentelemetry/sdk-node';

const ignored = /^\/(health(\/|$)|metrics(\?|$))/;
const sdk = new NodeSDK({
  traceExporter: new OTLPTraceExporter(),
  instrumentations: [
    getNodeAutoInstrumentations({
      '@opentelemetry/instrumentation-fs': { enabled: false },
      '@opentelemetry/instrumentation-http': { ignoreIncomingRequestHook: (req) => ignored.test(req.url ?? '') },
    }),
  ],
});
sdk.start();

// Flush on shutdown without taking over the application's own signal handling.
export const shutdownTelemetry = (): Promise<void> =>
  sdk.shutdown().catch((e: unknown) => console.error('telemetry shutdown failed', e));
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    void shutdownTelemetry().finally(() => {
      // Nobody else handles the signal: exit as Node would have done.
      if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
    });
  });
}
