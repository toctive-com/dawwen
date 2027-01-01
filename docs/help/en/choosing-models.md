# Choosing models

[العربية](../ar/choosing-models.md)

Dawwen uses AI for many small jobs: turning a voice note into words, pulling tasks out of a note, choosing the
workspace, writing the morning brief. Each job is a **task**, and each task has its own models. Dawwen comes with a
tested choice for every task, so you never have to change anything. When you want a cheaper model, or one that does a
task better, you change it here.

## Open the screen

**Me → Settings → AI models** on the phone, or **Settings → AI models** in the sidebar on the web and the desktop. You
can also search the settings for "model".

- Only the owner of the account can see and change these settings.
- They are kept on the server, not on your device, so the screen needs an internet connection. Without one it says
  "These settings need an internet connection." and offers "Try again".

## The list of tasks

Under "Tasks" each row is one task, such as "Extract items" or "Transcription", with the main model that runs it. The
badge next to it says where that choice comes from:

| Badge | Meaning |
| --- | --- |
| "Default" | Dawwen's own choice for this task. |
| "Server" | The person running the server changed it for everyone, for example while a provider is down. |
| "Yours" | You changed something in this task. |

A red badge means that a model of the task cannot be used now, and Dawwen skips it:

| Red badge | What to do |
| --- | --- |
| "No longer available" | The provider stopped offering the model. Choose another one. |
| "Can't do this task" | The model lacks something the task needs, such as structured output. Choose another one. |
| "Unknown model" | The model is not in Dawwen's list of models. Choose another one. |
| "Provider not set up" | A speech provider is off or has no key. Set it up under "Speech providers" on the same screen, or choose another model. |
| "Only for speech" | A speech model was chosen for a text task. Choose another one. |
| "The default chain is used" | Nothing you chose can run, so Dawwen runs the task with its own choice. |

Your notes are never lost when a model is skipped: the next model in the chain does the work.

## One task

Tap a task to open it. At the top are its name, what it does, and small facts: its key (such as `extract.items`), the
prompt version, how fast it must answer ("Interactive", "Pipeline", "Background" or "Within a day") and what a model
needs to do it ("Needs: Structured output, Tools").

### The model chain

The first model in "Model chain" is the **main model**; it answers. When it fails, the next one tries, in order.

- "Change main model" opens the list of models.
- "Add fallback" adds a model after the others. A chain has at most three fallbacks.
- The arrows move a fallback earlier or later, and × removes it.
- Without any fallback the task waits when the main model fails.
- "When the budget runs out: …" names what the task uses once the month's AI budget is spent: a cheaper model, plain code
  without a model, a fixed text, or a pause until next month. You cannot change it here.

### The list of models

The list shows **only the models that can do this task**. A search box at the top narrows it by name. The models with
the best eval score come first, then the cheapest. Each row shows:

- **Price**: dollars per one million tokens in and out, such as "$0.50 in · $3.00 out per 1M tokens". Speech models are
  "Priced per use".
- **Context**: how much text the model can read at once, such as "1,049K context".
- **ZDR**: the provider keeps nothing of what it is sent (zero data retention).
- **Batch**: the provider offers a cheaper, slower way for work that can wait.
- **Eval score**: how well the model did on Dawwen's tests for this task, from 0 to 100. A green "Eval 84" is a pass. A
  red "Eval 71, below a floor" means it failed at least one of the minimums the task must meet. A "Not evaluated"
  warning means nobody has tested it on this task yet.

For speech tasks the model names start with the way they are reached, such as `openrouter:google/…` or
`elevenlabs:…`. For the voice that reads aloud, the list also repeats the voice cost rule.

### Parameters

Most people leave these alone.

- "Reasoning": how much the model thinks before it answers, from "Off" to "High". More thinking is slower and costs
  more.
- "Temperature": from 0 to 2. Lower is steadier, higher more varied. Empty uses the model's own default.
- "Max output tokens": the longest answer allowed, up to the task's limit. Empty uses the task's limit.

### Save

"Save" works once something changed. When a model you chose has no eval result for the task, Dawwen asks first:
"Use a model that was not evaluated?". "Use anyway" saves it, and the change is recorded in your history; "Cancel"
goes back.

The server checks every model of the chain again on each save. A model that cannot do the task, or that is no longer
offered, is refused with a message, and nothing is changed.

### Back to the default

"Reset to default" appears once you changed the task. It removes all your changes to this task at once, and the badge
says "Default" (or "Server") again.

## Privacy

Which providers may read what is not a setting: providers that train on what they are sent are never used, and text
written by other people (a forwarded WhatsApp message, an email) goes only to providers that keep nothing. Changing a
model here does not change that.

## Speech providers

Below the tasks, "Speech providers" lets you add your own keys for ElevenLabs, Azure or Google, so their models appear
in the speech tasks. Keys are stored encrypted on the server and never shown again.
