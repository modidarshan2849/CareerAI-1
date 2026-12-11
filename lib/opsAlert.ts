export async function sendOpsAlert(params: {
  source: string;
  severity: "warning" | "critical";
  message: string;
  metrics?: Record<string, string | number>;
}) {
  const webhookUrl = process.env.OPS_ALERT_WEBHOOK_URL;
  if (!webhookUrl) return;

  const text = `[CareerAI ${params.severity.toUpperCase()}] ${params.source}: ${params.message}${
    params.metrics ? `\nMetrics: ${JSON.stringify(params.metrics)}` : ""
  }`;

  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, content: text }),
    });
  } catch {
    // Non-blocking alert failure
  }
}
