import {
  AlignLeft,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Ban,
  Cloud,
  DatabaseZap,
  FileText,
  Laptop,
  ScanLine,
  Server,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

/**
 * The architecture, drawn rather than listed.
 *
 * Two zones — this browser and the server — with a boundary band between them
 * that names everything crossing it, and the one thing that doesn't. The
 * palette is deliberately the quiet end of the set: rules, sunk panels, ink.
 * The chartreuse belongs to the key-point highlighter; lending any of it here
 * would put two things on the page competing to be looked at first.
 */

interface Step {
  icon: LucideIcon;
  title: string;
  detail: string;
}

const DEVICE_STEPS: readonly Step[] = [
  { icon: FileText, title: "Your file", detail: "pdf · png · jpeg · webp" },
  {
    icon: ScanLine,
    title: "Read in this tab",
    detail: "pdf.js text layer, else tesseract.js OCR",
  },
  {
    icon: AlignLeft,
    title: "Extracted text",
    detail: "plain text, held in memory",
  },
];

const SERVER_STEPS: readonly Step[] = [
  { icon: Server, title: "Summarize request", detail: "POST /api/summarize" },
  {
    icon: Sparkles,
    title: "Summary generated",
    detail: "text fenced to the model as untrusted data",
  },
  {
    icon: DatabaseZap,
    title: "Nothing retained",
    detail: "no store, no database, no text logs",
  },
];

function Zone({
  icon: Icon,
  label,
  aside,
  steps,
}: {
  icon: LucideIcon;
  label: string;
  aside: string;
  steps: readonly Step[];
}) {
  return (
    <div className="p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="mono-meta flex items-center gap-2 text-ink">
          <Icon className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          {label}
        </p>
        <p className="mono-data">{aside}</p>
      </div>

      <ol className="mt-5">
        {steps.map((step, index) => (
          <li key={step.title} className="relative flex gap-3.5 pb-5 last:pb-0">
            {index < steps.length - 1 && (
              <span
                aria-hidden="true"
                className="absolute top-9 bottom-1 left-4 w-px bg-rule"
              />
            )}
            <span
              aria-hidden="true"
              className="relative grid size-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-sunk text-muted"
            >
              <step.icon className="size-4" strokeWidth={1.5} />
            </span>
            <div className="min-w-0 pt-0.5">
              <p className="text-sm leading-snug font-medium">{step.title}</p>
              <p className="mono-data mt-1.5 break-words">{step.detail}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** One item moving across the boundary. The arrow follows the layout axis. */
function Crossing({
  forward,
  what,
  note,
}: {
  forward: boolean;
  what: string;
  note: string;
}) {
  const Along = forward ? ArrowRight : ArrowLeft;
  const Across = forward ? ArrowDown : ArrowUp;

  return (
    <li className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className="mt-0.5 flex size-5 shrink-0 items-center justify-center text-ink"
      >
        <Along className="hidden size-4 lg:block" strokeWidth={2} />
        <Across className="size-4 lg:hidden" strokeWidth={2} />
      </span>
      <span className="min-w-0">
        <span className="mono-data block text-ink">{what}</span>
        <span className="mono-meta mt-1 block">{note}</span>
      </span>
    </li>
  );
}

/**
 * The strongest element in the panel, and the one to read first: a sunk
 * channel between the two zones, listing everything that crosses it.
 */
function Boundary() {
  return (
    <div className="flex flex-col justify-center gap-5 border-y border-dashed border-ink/30 bg-sunk px-5 py-6 lg:border-x lg:border-y-0 lg:px-4 lg:py-8">
      <p className="mono-meta text-ink lg:text-center">Network boundary</p>

      <ul className="space-y-4">
        <Crossing forward what="extracted text" note="crosses" />
        <Crossing forward={false} what="summary json" note="comes back" />
      </ul>

      <div className="flex items-start gap-3 border-t border-rule pt-4">
        <span
          aria-hidden="true"
          className="mt-0.5 flex size-5 shrink-0 items-center justify-center text-muted"
        >
          <Ban className="size-4" strokeWidth={2} />
        </span>
        <span className="min-w-0">
          <span className="mono-data block text-ink line-through decoration-ink/45">
            the file itself
          </span>
          <span className="mono-meta mt-1 block">never crosses</span>
        </span>
      </div>
    </div>
  );
}

function Term({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded-[2px] bg-sunk px-1 py-px font-mono text-[0.85em] text-ink">
      {children}
    </code>
  );
}

interface Spec {
  term: string;
  body: React.ReactNode;
}

const SPECS: readonly Spec[] = [
  {
    term: "Extraction",
    body: (
      <>
        <Term>pdf.js</Term> and <Term>tesseract.js</Term> run in workers on this
        page. The document file is never uploaded &mdash; only the text they
        produce is sent.
      </>
    ),
  },
  {
    term: "Third-party requests",
    body: (
      <>
        Tesseract&rsquo;s worker, WASM core, and language pack are served from
        this app&rsquo;s own origin. At runtime the page requests nothing from a
        third party except Google Fonts.
      </>
    ),
  },
  {
    term: "Retention",
    body: (
      <>
        The server keeps nothing: no storage, no database, no logging of
        document text. Responses are sent <Term>Cache-Control: no-store</Term>.
      </>
    ),
  },
  {
    term: "Abuse limits",
    body: (
      <>
        The API is rate limited per client IP and enforces a request body
        ceiling. A refusal comes back as <Term>429</Term> with{" "}
        <Term>Retry-After</Term>, and errors never expose internals.
      </>
    ),
  },
  {
    term: "Prompt injection",
    body: (
      <>
        Document text reaches the model fenced as untrusted data, with
        instructions not to follow directions found inside it.
      </>
    ),
  },
  {
    term: "Content-Security-Policy",
    body: (
      <>
        A strict policy is served for the app: no inline event handlers, no{" "}
        <Term>eval</Term>, and no external resources beyond the font host.
      </>
    ),
  },
];

export function HowItWorks() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-title"
      className="scroll-mt-8 border-t border-rule"
    >
      <div className="mx-auto w-full max-w-[86rem] px-5 py-12 sm:px-8 sm:py-16">
        <div className="max-w-2xl">
          <p className="mono-meta mb-4 flex items-center gap-2">
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            How this works
          </p>
          <h2
            id="how-it-works-title"
            className="font-display text-title font-medium tracking-[-0.02em]"
          >
            The document stays on your device.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-muted">
            This page does the reading. The server only ever sees text you could
            have pasted in yourself &mdash; and it keeps none of it.
          </p>
        </div>

        <div className="panel mt-8 overflow-hidden">
          <div className="grid lg:grid-cols-[minmax(0,1fr)_11.5rem_minmax(0,1fr)]">
            <Zone
              icon={Laptop}
              label="This device"
              aside="in the browser"
              steps={DEVICE_STEPS}
            />
            <Boundary />
            <Zone
              icon={Cloud}
              label="The server"
              aside="stateless"
              steps={SERVER_STEPS}
            />
          </div>
        </div>

        <dl className="mt-8 grid gap-x-10 gap-y-6 sm:grid-cols-2">
          {SPECS.map((spec) => (
            <div key={spec.term} className="border-t border-rule pt-3.5">
              <dt className="mono-meta text-ink">{spec.term}</dt>
              <dd className="mt-2 text-sm leading-relaxed text-muted">
                {spec.body}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
