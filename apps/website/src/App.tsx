
const features = [
  {
    icon: "⚡",
    title: "One-click sharing",
    description: "Turn your locally running project into a shareable public link without complicated deployment."
  },
  {
    icon: "🔒",
    title: "Password protected",
    description: "Control who gets access to your development environment with password-based protection."
  },
  {
    icon: "🔍",
    title: "Automatic detection",
    description: "Find your running local application without manually configuring every project."
  },
  {
    icon: "🌐",
    title: "Share anywhere",
    description: "Send a link to teammates, clients or friends. They just open it in their browser."
  }
];

const steps = [
  ["01", "Open easeDemo", "Launch the desktop application and let it find your running project."],
  ["02", "Set your password", "Choose a password to protect access to your local application."],
  ["03", "Start sharing", "Get your public URL, copy it and share it with anyone."]
];

const DOWNLOAD_URL =
  "https://github.com/BattuNarayana/easeDemo/releases/download/v1.0.0/easeDemo.Setup.1.0.0.exe";

function App() {
  return (
    <div className="min-h-screen overflow-hidden bg-[#08090d] text-white">
      <nav className="mx-auto flex max-w-7xl items-center justify-between px-6 py-6">
        <a href="#" className="text-2xl font-bold tracking-tight">
          ease<span className="text-violet-400">Demo</span>
        </a>

        <div className="hidden items-center gap-8 text-sm text-gray-400 md:flex">
          <a href="#features" className="transition hover:text-white">Features</a>
          <a href="#how-it-works" className="transition hover:text-white">How it works</a>
          <a href="#about" className="transition hover:text-white">About</a>
        </div>

        <a
  href={DOWNLOAD_URL}
  className="rounded-full border border-violet-400/40 bg-violet-500/10 px-5 py-2.5 text-sm text-violet-300 transition hover:bg-violet-500/20"
>
  Download ↗
</a>
      </nav>

      <main>
        <section className="relative mx-auto flex max-w-7xl flex-col items-center px-6 pb-24 pt-20 text-center md:pt-28">
          <div className="pointer-events-none absolute left-1/2 top-0 -z-0 h-96 w-96 -translate-x-1/2 rounded-full bg-violet-600/20 blur-[130px]" />

          <div className="relative rounded-full border border-violet-400/25 bg-violet-500/10 px-4 py-2 text-xs font-medium tracking-widest text-violet-300">
            LOCAL DEVELOPMENT. MADE SHAREABLE.
          </div>

          <h1 className="relative mt-9 max-w-5xl text-5xl font-bold leading-tight tracking-tight sm:text-6xl md:text-7xl">
            Your localhost.
            <br />
            <span className="bg-gradient-to-r from-violet-400 via-purple-300 to-blue-400 bg-clip-text text-transparent">
              Shared with the world.
            </span>
          </h1>

          <p className="relative mt-7 max-w-2xl text-base leading-8 text-gray-400 md:text-lg">
            Share your locally running web projects through a secure public link.
            No deployment. No complicated setup. Just easeDemo.
          </p>

          <div className="relative mt-9 flex flex-col gap-4 sm:flex-row">
  <a
    href={DOWNLOAD_URL}
    className="rounded-xl bg-violet-600 px-7 py-3.5 font-semibold transition hover:bg-violet-500"
  >
    Download for Windows <span className="ml-2">↓</span>
  </a>

  <a
    href="#how-it-works"
    className="rounded-xl border border-white/15 px-7 py-3.5 font-semibold text-gray-300 transition hover:bg-white/5"
  >
    How it works
  </a>
</div>

          <div className="relative mt-16 w-full max-w-4xl rounded-2xl border border-white/10 bg-[#11131c] p-3 text-left shadow-2xl shadow-violet-950/30 sm:p-5">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-yellow-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-green-400" />
                <span className="ml-3 text-sm text-gray-400">easeDemo workspace</span>
              </div>
              <span className="rounded-full bg-green-500/10 px-3 py-1 text-xs text-green-400">● Session live</span>
            </div>

            <div className="grid gap-6 py-7 md:grid-cols-2 md:items-center">
              <div>
                <p className="text-sm text-gray-500">YOUR PROJECT</p>
                <h3 className="mt-2 text-2xl font-semibold">my-awesome-project</h3>
                <p className="mt-2 text-sm text-gray-400">Local application detected on port 5173</p>
                <div className="mt-6 inline-flex items-center gap-2 rounded-lg bg-green-500/10 px-3 py-2 text-sm text-green-400">
                  <span>✓</span> Ready to share
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#090b12] p-4">
                <p className="text-xs font-medium tracking-wider text-gray-500">YOUR PUBLIC LINK</p>
                <div className="mt-3 break-all rounded-lg border border-violet-400/20 bg-violet-500/5 p-3 text-sm text-violet-300">
                  your-project.trycloudflare.com
                </div>
                <div className="mt-4 flex items-center justify-between text-xs text-gray-400">
                  <span>🔒 Password protected</span>
                  <span className="text-violet-300">Copy link ↗</span>
                </div>
              </div>
            </div>
            <p className="border-t border-white/10 pt-3 text-center text-xs text-gray-600">
              Illustrative product preview — not a live dashboard.
            </p>
          </div>
        </section>

        <section id="features" className="border-t border-white/5 bg-[#0c0d13] px-6 py-24">
          <div className="mx-auto max-w-7xl">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold tracking-widest text-violet-400">WHY easeDemo</p>
              <h2 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
                Development should be local.
                <span className="text-gray-500"> Sharing shouldn't be difficult.</span>
              </h2>
            </div>

            <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {features.map((feature) => (
                <div key={feature.title} className="rounded-2xl border border-white/10 bg-white/[0.02] p-6 transition hover:-translate-y-1 hover:border-violet-400/40">
                  <div className="text-3xl">{feature.icon}</div>
                  <h3 className="mt-6 text-lg font-semibold">{feature.title}</h3>
                  <p className="mt-3 text-sm leading-7 text-gray-400">{feature.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="how-it-works" className="px-6 py-24">
          <div className="mx-auto max-w-7xl">
            <div className="text-center">
              <p className="text-sm font-semibold tracking-widest text-violet-400">SIMPLE WORKFLOW</p>
              <h2 className="mt-4 text-3xl font-bold sm:text-4xl">Three steps. That's it.</h2>
              <p className="mt-4 text-gray-400">From localhost to a shareable link.</p>
            </div>

            <div className="mt-14 grid gap-6 md:grid-cols-3">
              {steps.map(([number, title, description]) => (
                <div key={number} className="rounded-2xl border border-white/10 bg-[#11131a] p-7">
                  <span className="text-4xl font-bold text-violet-400/70">{number}</span>
                  <h3 className="mt-7 text-xl font-semibold">{title}</h3>
                  <p className="mt-3 text-sm leading-7 text-gray-400">{description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="about" className="px-6 pb-24">
          <div className="mx-auto max-w-5xl rounded-3xl border border-violet-400/20 bg-gradient-to-br from-violet-950/50 to-[#11131a] px-7 py-16 text-center sm:px-12">
            <p className="text-sm font-semibold tracking-widest text-violet-300">BUILT FOR DEVELOPERS</p>
            <h2 className="mt-5 text-3xl font-bold sm:text-5xl">Stop deploying just to demonstrate.</h2>
            <p className="mx-auto mt-5 max-w-2xl leading-8 text-gray-400">
              Your project is already running. easeDemo aims to make sharing it as simple as starting it.
            </p>
            <a href="#features" className="mt-8 inline-block rounded-xl bg-white px-7 py-3.5 font-semibold text-black transition hover:bg-violet-200">
              Explore easeDemo →
            </a>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10 px-6 py-8">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 text-sm text-gray-500 sm:flex-row">
          <p className="text-lg font-bold text-white">ease<span className="text-violet-400">Demo</span></p>
          <p>Built to make local development shareable.</p>
          <p>© {new Date().getFullYear()} easeDemo</p>
        </div>
      </footer>
    </div>
  );
}

export default App;
