// Cloud computer providers listed in the Cloud Computers area.
// Source: the table AA pasted on 2026-12-26 (free offer, card, access, links).
// The catalogue is data only; adapters.ts holds the calls.

export type CloudProviderGroup = "sandbox" | "cli-ssh" | "browser";

export interface CloudProvider {
  id: string;
  name: string;
  /** The free plan, in the provider's own words. */
  freeTier: string;
  offer: string;
  cardRequired: boolean;
  access: "API key" | "CLI";
  features: string[];
  pricing: string;
  docs: string;
  group: CloudProviderGroup;
  /** The CLI a plain VM provider needs, when it needs one. */
  cli?: { bin: string; login: string; key: string };
}

export const CLOUD_PROVIDERS: CloudProvider[] = [
  { id: "freestyle", name: "Freestyle", freeTier: "Monthly free", offer: "200 vCPU-hrs, 400 GiB memory-hrs, 60,000 GiB storage-hrs, 50 GB data transfer per month", cardRequired: false, access: "API key", features: ["Compute", "persistent disk", "checkpoints"], pricing: "https://www.freestyle.sh/pricing", docs: "https://docs.freestyle.sh", group: "sandbox" },
  { id: "modal-sandboxes", name: "Modal Sandboxes", freeTier: "Monthly free", offer: "$30/month recurring compute credit", cardRequired: true, access: "API key", features: ["Compute", "GPU", "persistent disk", "checkpoints"], pricing: "https://modal.com/pricing", docs: "https://modal.com/docs/guide/sandbox", group: "sandbox" },
  { id: "upstash-box", name: "Upstash Box", freeTier: "Monthly free", offer: "5 CPU hours per month", cardRequired: false, access: "API key", features: ["Compute", "browser", "persistent disk"], pricing: "https://upstash.com/pricing", docs: "https://upstash.com/docs/box/overall/pricing", group: "sandbox" },
  { id: "tensorlake", name: "Tensorlake", freeTier: "Monthly free", offer: "1 concurrent sandbox, 2-hour max session", cardRequired: false, access: "API key", features: ["Compute", "persistent disk", "checkpoints"], pricing: "https://www.tensorlake.ai/pricing", docs: "https://docs.tensorlake.ai", group: "sandbox" },
  { id: "vercel-sandbox", name: "Vercel Sandbox", freeTier: "Monthly free", offer: "5 hours/mo active CPU, 420 GB-hrs/mo provisioned memory, 5,000 creations/mo, 20 GB/mo data transfer", cardRequired: false, access: "API key", features: ["Compute", "persistent disk", "checkpoints"], pricing: "https://vercel.com/pricing", docs: "https://vercel.com/docs/vercel-sandbox", group: "sandbox" },
  { id: "railway-sandboxes", name: "Railway Sandboxes", freeTier: "Trial credits", offer: "$5 one-time credit (30 days trial grant) or $5/month Free plan credit", cardRequired: false, access: "API key", features: ["Compute", "persistent disk", "checkpoints"], pricing: "https://railway.com/pricing", docs: "https://docs.railway.com", group: "sandbox" },
  { id: "google-cloud", name: "Google Cloud", freeTier: "Monthly free", offer: "180,000 vCPU-sec + 360,000 GiB-sec + 2M requests/mo", cardRequired: true, access: "CLI", features: ["Compute", "persistent disk"], pricing: "https://cloud.google.com/free", docs: "https://cloud.google.com/free/docs/free-cloud-features", group: "cli-ssh", cli: {"bin":"gcloud","login":"gcloud auth login","key":"no API key; the CLI sign-in is the credential"} },
  { id: "koyeb", name: "Koyeb", freeTier: "Monthly free", offer: "1 Free Web Service instance, 1 Free Serverless Postgres database (5 active hours/month), 100 GB/month outbound bandwidth", cardRequired: true, access: "API key", features: ["Compute"], pricing: "https://www.koyeb.com/pricing", docs: "https://www.koyeb.com/pricing", group: "cli-ssh", cli: {"bin":"koyeb","login":"koyeb login","key":"API token"} },
  { id: "daytona", name: "Daytona", freeTier: "Trial credits", offer: "$200 in free compute", cardRequired: false, access: "API key", features: ["Compute", "GPU", "persistent disk", "checkpoints"], pricing: "https://www.daytona.io/pricing", docs: "https://www.daytona.io/docs", group: "sandbox" },
  { id: "blaxel", name: "Blaxel", freeTier: "Trial credits", offer: "Up to $200 in free trial credits", cardRequired: false, access: "API key", features: ["Compute", "persistent disk", "checkpoints"], pricing: "https://blaxel.ai/pricing", docs: "https://docs.blaxel.ai", group: "sandbox" },
  { id: "e2b", name: "E2B", freeTier: "Trial credits", offer: "$100 one-time credit", cardRequired: false, access: "API key", features: ["Compute", "browser", "persistent disk", "checkpoints"], pricing: "https://e2b.dev/pricing", docs: "https://e2b.dev/docs", group: "sandbox" },
  { id: "fly-io-sprites", name: "Fly.io Sprites", freeTier: "Monthly free", offer: "$1 trial credit / $5 usage per month", cardRequired: false, access: "API key", features: ["Compute", "persistent disk", "checkpoints"], pricing: "https://sprites.dev", docs: "https://fly.io/docs/sprites/", group: "sandbox", cli: {"bin":"fly","login":"fly auth login","key":"API token"} },
  { id: "steel", name: "Steel", freeTier: "Trial credits", offer: "$30 one-time credits", cardRequired: false, access: "API key", features: ["Compute", "browser", "persistent disk"], pricing: "https://steel.dev/pricing", docs: "https://docs.steel.dev", group: "sandbox" },
  { id: "browserbase", name: "Browserbase", freeTier: "Monthly free", offer: "1 browser hour", cardRequired: false, access: "API key", features: ["Compute", "browser"], pricing: "https://www.browserbase.com/pricing", docs: "https://docs.browserbase.com", group: "sandbox" },
  { id: "anchor-browser", name: "Anchor Browser", freeTier: "Monthly free", offer: "5 credits/month", cardRequired: false, access: "API key", features: ["Compute", "browser"], pricing: "https://anchorbrowser.io/pricing", docs: "https://docs.anchorbrowser.io", group: "sandbox" },
  { id: "browserless", name: "Browserless", freeTier: "Monthly free", offer: "1,000 units/mo", cardRequired: false, access: "API key", features: ["Browser"], pricing: "https://www.browserless.io/pricing", docs: "https://docs.browserless.io", group: "browser" },
  { id: "kernel", name: "Kernel", freeTier: "Monthly free", offer: "$5 credit/mo", cardRequired: false, access: "API key", features: ["Compute", "browser", "persistent disk", "checkpoints"], pricing: "https://www.onkernel.com/pricing", docs: "https://www.kernel.sh/docs/info/pricing", group: "sandbox" },
  { id: "aws", name: "AWS", freeTier: "Trial credits", offer: "1M requests + 400,000 GB-sec/mo forever", cardRequired: true, access: "CLI", features: ["Compute", "browser", "persistent disk"], pricing: "https://aws.amazon.com/free/", docs: "https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/", group: "cli-ssh", cli: {"bin":"aws","login":"aws configure","key":"Access key ID and secret key from IAM"} },
  { id: "microsoft-azure", name: "Microsoft Azure", freeTier: "Trial credits", offer: "180,000 vCPU-sec + 360,000 GiB-sec + 2M requests/mo", cardRequired: true, access: "CLI", features: ["Compute"], pricing: "https://azure.microsoft.com/en-us/free/", docs: "https://learn.microsoft.com/en-us/azure/container-apps/sessions", group: "cli-ssh", cli: {"bin":"az","login":"az login","key":"no API key; the CLI sign-in is the credential"} },
  { id: "cloudflare-workers", name: "Cloudflare Workers", freeTier: "Monthly free", offer: "100,000 requests/day, 10ms CPU time per invocation, 128MB RAM, 1GB Workers KV stored data", cardRequired: false, access: "API key", features: ["Compute", "persistent disk"], pricing: "https://developers.cloudflare.com/workers/platform/pricing/", docs: "https://developers.cloudflare.com/workers/platform/limits/", group: "sandbox" },
  { id: "oracle-cloud-oci", name: "Oracle Cloud (OCI)", freeTier: "Monthly free", offer: "1,500 OCPU hours and 9,000 GB hours per month", cardRequired: true, access: "CLI", features: ["Compute", "persistent disk"], pricing: "https://www.oracle.com/cloud/free/", docs: "https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm", group: "cli-ssh", cli: {"bin":"oci","login":"oci setup config","key":"OCI config file"} },
  { id: "digitalocean", name: "DigitalOcean", freeTier: "Trial credits", offer: "$5 promotional credit valid 90 days", cardRequired: true, access: "API key", features: ["Compute", "browser", "GPU", "persistent disk", "checkpoints"], pricing: "https://www.digitalocean.com/pricing", docs: "https://docs.digitalocean.com/", group: "cli-ssh", cli: {"bin":"doctl","login":"doctl auth init","key":"Personal access token"} },
  { id: "linode-akamai", name: "Linode (Akamai)", freeTier: "Trial credits", offer: "$100 promotional credit valid for 60 days", cardRequired: true, access: "API key", features: ["Compute", "GPU", "persistent disk", "checkpoints"], pricing: "https://www.linode.com/pricing/", docs: "https://techdocs.akamai.com/cloud-computing/docs", group: "cli-ssh", cli: {"bin":"linode-cli","login":"linode-cli configure","key":"Personal access token"} },
  { id: "vultr", name: "Vultr", freeTier: "Trial credits", offer: "1 instance (1 vCPU / 512 MB RAM / 10 GB SSD / 2 TB bandwidth)", cardRequired: true, access: "API key", features: ["Compute", "GPU", "persistent disk"], pricing: "https://www.vultr.com/pricing/", docs: "https://docs.vultr.com/", group: "cli-ssh", cli: {"bin":"vultr-cli","login":"VULTR_API_KEY=... vultr-cli","key":"Personal access token"} },
  { id: "droneship", name: "Droneship", freeTier: "Monthly free", offer: "30 sandbox hours a month", cardRequired: false, access: "API key", features: ["Compute", "persistent disk"], pricing: "https://droneship.run/", docs: "https://droneship.run/", group: "sandbox" },
  { id: "boat", name: "Boat", freeTier: "Time-limited trial", offer: "25 compute hours", cardRequired: true, access: "API key", features: ["Compute", "browser", "persistent disk", "checkpoints"], pricing: "https://boat.dev", docs: "https://boat.dev", group: "sandbox" },
  { id: "offstage", name: "Offstage", freeTier: "Trial credits", offer: "Sign-up free trial credit grant", cardRequired: false, access: "API key", features: ["Compute", "macOS", "persistent disk", "checkpoints"], pricing: "https://offstage.cloud/", docs: "https://offstage.cloud/", group: "sandbox" },
  { id: "createos", name: "CreateOS", freeTier: "Trial credits", offer: "500 free credits", cardRequired: false, access: "API key", features: ["Compute", "browser", "persistent disk", "checkpoints"], pricing: "https://createos.dev", docs: "https://createos.dev", group: "sandbox" },
  { id: "padar-ai", name: "Padar.ai", freeTier: "Time-limited trial", offer: "16 GB RAM on Padar cloud for one month", cardRequired: false, access: "API key", features: ["Compute", "persistent disk"], pricing: "https://www.padar.ai/", docs: "https://www.padar.ai/", group: "sandbox" },
  { id: "cloudroom", name: "Cloudroom", freeTier: "Trial credits", offer: "1,000 one-time Cloud Credits and 10 Cloud threads included", cardRequired: false, access: "API key", features: ["Compute", "persistent disk", "checkpoints"], pricing: "https://www.cloudroom.dev", docs: "https://www.cloudroom.dev", group: "sandbox" },
  { id: "tenki-sandbox", name: "Tenki Sandbox", freeTier: "Trial credits", offer: "$100 one-time credit upon adding a payment method", cardRequired: true, access: "API key", features: ["Compute", "persistent disk"], pricing: "https://tenki.cloud/docs/sandbox/sdk", docs: "https://tenki.cloud/docs/sandbox/sdk", group: "sandbox" },
  { id: "momentic", name: "Momentic", freeTier: "Monthly free", offer: "$50/month free credit", cardRequired: false, access: "API key", features: ["Compute", "browser", "GPU"], pricing: "https://momentic.ai/", docs: "https://momentic.ai/", group: "sandbox" },
  { id: "trunchbull", name: "Trunchbull", freeTier: "Monthly free", offer: "1 managed sandbox hour per month and 1,000 run cases per month", cardRequired: false, access: "API key", features: ["Compute"], pricing: "https://trunchbull.dev", docs: "https://trunchbull.dev", group: "sandbox" },
  { id: "briq", name: "briq", freeTier: "Trial credits", offer: "EUR 10 one-time starter credits", cardRequired: false, access: "API key", features: ["Compute", "browser", "persistent disk", "checkpoints"], pricing: "https://briq.cloud/docs/sandbox", docs: "https://briq.cloud/docs/sandbox", group: "sandbox" },
  { id: "instabox", name: "InstaBox", freeTier: "Monthly free", offer: "1 running machine, 4 vCPU / 8 GiB RAM, 20 GiB disk, 100 GiB egress/mo", cardRequired: true, access: "API key", features: ["Compute", "browser", "persistent disk", "checkpoints"], pricing: "https://instabox.sh/pricing", docs: "https://instabox.sh/docs", group: "sandbox" },
  { id: "mobile-next", name: "Mobile Next", freeTier: "Monthly free", offer: "Monthly recurring device minutes on real iOS and Android devices", cardRequired: false, access: "API key", features: ["Compute", "GPU"], pricing: "https://mobilenext.ai", docs: "https://mobilenext.ai", group: "sandbox" },
  { id: "runtime", name: "Runtime", freeTier: "Time-limited trial", offer: "$5.00 usage credit over 7 days", cardRequired: true, access: "API key", features: ["Compute", "browser", "persistent disk", "checkpoints"], pricing: "https://withruntime.com/docs/go", docs: "https://withruntime.com/docs/go", group: "sandbox" },
  { id: "eased", name: "Eased", freeTier: "Promo free (limited time)", offer: "Early access open sign-up with no paid plans yet", cardRequired: false, access: "API key", features: ["Compute", "browser", "persistent disk"], pricing: "https://eased.ai", docs: "https://eased.ai", group: "sandbox" },
  { id: "testmu-embody", name: "TestMu Embody", freeTier: "Trial credits", offer: "500 credits once (60-minute trial), no card required", cardRequired: false, access: "API key", features: ["Compute", "browser", "GPU", "macOS", "persistent disk", "checkpoints"], pricing: "https://www.testmuai.com/embody/", docs: "https://www.testmuai.com/embody/", group: "sandbox" },
  { id: "nova-cloud-computer", name: "Nova Cloud Computer", freeTier: "Time-limited trial", offer: "14 days at 1x daily usage", cardRequired: false, access: "API key", features: ["Compute", "persistent disk"], pricing: "https://nova-cloud-computer.vercel.app", docs: "https://nova-cloud-computer.vercel.app", group: "sandbox" },
  { id: "tenki", name: "Tenki", freeTier: "Trial credits", offer: "$100 one-time credit with payment method", cardRequired: true, access: "API key", features: ["Compute", "browser", "persistent disk", "checkpoints"], pricing: "https://tenki.dev", docs: "https://tenki.dev", group: "sandbox" },
];

export function providerById(id: string): CloudProvider | undefined {
  return CLOUD_PROVIDERS.find((provider) => provider.id === id);
}

/** A short numbered guide in plain words, per provider. */
export function setupGuide(provider: CloudProvider): string[] {
  const key = provider.access === "CLI" ? "credential" : "API key";
  const steps = [
    `Open ${provider.docs} and create an account. ${provider.cardRequired ? "This provider asks for a card." : "No card is needed."}`,
    provider.access === "CLI"
      ? `Install the ${provider.cli?.bin ?? "provider"} command line tool on this Mac, then run: ${provider.cli?.login ?? "the provider login command"}.`
      : `In the provider dashboard, open the API keys page and create a key. Copy it once; most providers show it only one time.`,
    `Paste the ${key} here. AKRA keeps it in the app's secret store, never in a file in git.`,
    "Press Test connection. The app makes one small real call to the provider and shows the answer.",
    provider.group === "browser"
      ? "Open the widget and the bot can use this browser through its browser tool."
      : "Start a machine, then the bot can run shell commands and move files in and out of it.",
  ];
  if (provider.id === "modal-sandboxes") {
    steps.push("Modal Sandboxes have no public REST API for start, exec, or files in AKRA yet. Use the Modal SDK or CLI (modal token set), or its dashboard.");
  } else if (provider.group === "sandbox") {
    steps.push("If this provider has no public API adapter wired in AKRA yet, Test connection will say so honestly; use its dashboard or CLI until an adapter is added.");
  }
  return steps;
}
