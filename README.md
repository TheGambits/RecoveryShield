# Recovery Shield — Voice-First AI Safety & Complaint Assistance Platform

Recovery Shield is a voice-first, mobile-friendly Progressive Web App (PWA) designed to help Indian borrowers experiencing harassment from illegal or abusive digital lending apps speak about what happened in their own language, organize evidence into a structured timeline, draft verified formal complaints (RBI Sachet, National Cyber Crime Portal, and Local Police), and alert trusted contacts safely.

> **Disclaimer:** Recovery Shield helps prepare complaint drafts. It is not a legal service and does not provide legal advice.

---

## Architecture Diagram

```text
User (Hindi / Hinglish / English / Regional Languages)
  │
  ▼
Recovery Shield PWA (React + TypeScript + Tailwind + Vite PWA)
  ├── Voice Interaction Controller (7-state machine: idle/listening/transcribing/processing/responding/confirmation_required/error)
  ├── Pluggable STT Layer (Web Speech API live streaming + MediaRecorder → Gemini Audio fallback; Wispr Flow adapter-ready)
  ├── Multilingual TTS Layer (Browser SpeechSynthesis hi-IN/en-IN + optional Gemini Neural TTS fallback)
  ├── On-Device Privacy Store (localStorage + Offline Draft Queue + Local SHA-256 PIN + Daily Khata Calculator Disguise)
  │
  ▼ HTTPS / JSON REST API
Express TypeScript Backend (server.ts, Port 3000)
  ├── REST Case, Evidence, Complaint & Contact-Shield Endpoints
  ├── Emotional Safety / Crisis Circuit-Breaker
  └── Server-Side Gemini AI Service (@google/genai — API key strictly server-side)
        ├── gemini-4-hydrogen        → Classification, threat scoring, complaint drafting, voice editing, intent routing
        ├── gemini-3.5-transcribe    → Accent-resilient Hindi/Hinglish audio transcription fallback
        └── gemini-3.8-flash-lite-tts→ Optional calm Hindi/Hinglish neural TTS fallback
```

---

## Live vs. Simulated Features

| Capability | Live Mode | Demo Mode |
| --- | --- | --- |
| Speech Recognition (STT) | Live Web Speech API (`hi-IN`/`en-IN`) + Gemini Audio fallback (`gemini-3.5-transcribe`) | Progressive simulated demo playback + full live mic still available |
| AI Classification & Threat Assessment | Live server-side Gemini (`gemini-4-hydrogen`) structured JSON | Preloaded synthetic case (*QuickRupee Cash*) + live Gemini on new entries |
| Complaint Generation & Voice Edits | Live server-side Gemini generating RBI Sachet, Cyber Crime & Police drafts | Live Gemini or offline structured templates |
| Portal Submission | Opens official portals (`sachet.rbi.org.in`, `cybercrime.gov.in`); manual confirmation only | Explicitly labelled **Demo Mode — Simulated Submission** |
| Contact Shield Delivery | Copy / native Web Share (`navigator.share`) to WhatsApp or SMS | Explicitly labelled **Demo Mode — Simulated Send** using synthetic contacts |
| Data Persistence | On-device browser storage + Express session mirror (zero sign-up) | Isolated synthetic Demo dataset (never alters real user data) |

### Note on Wispr Flow Integration
Wispr Flow does not expose a direct client-side browser SDK for web apps. Rather than fabricating a non-existent SDK, `src/services/sttProvider.ts` isolates speech capture behind a clean provider controller (`DualEngineSttController`) so Wispr Flow can be plugged in cleanly when an official web/native bridge is available.

---

## REST API Reference

- `GET /api/health` — Server health & AI readiness check.
- `POST /api/cases` — Create or update a case record.
- `GET /api/cases/:id` — Retrieve case, evidence, complaints, and contact shield draft.
- `GET /api/cases/:id/progress` — Retrieve accurate 3-step case progress.
- `DELETE /api/cases/:id` — Delete a case and all associated records.
- `POST /api/evidence` — Save confirmed evidence entry.
- `POST /api/evidence/analyze` — Classify transcript into structured harassment categories, threat level, and calm spoken reply.
- `POST /api/complaints/generate` — Generate RBI Sachet, Cyber Crime, and Police complaint drafts.
- `GET /api/complaints/:id` — Fetch a complaint draft.
- `PATCH /api/complaints/:id` — Save manual edits or apply natural-language AI edits (*"Loan app ka naam add karo"*, *"Isko thoda formal banao"*).
- `POST /api/complaints/:id/confirm` — Record review, confirmation, or Demo simulated submission.
- `POST /api/contact-shield/preview` — Draft calm trusted-contact warning message.
- `POST /api/contact-shield/confirm` — Record explicit consent and simulated preview confirmation.
- `POST /api/voice/transcribe` — Transcribe base64 audio via `gemini-3.5-transcribe`.
- `POST /api/voice/intent` — Classify natural Hindi/Hinglish/English voice commands.
- `POST /api/voice/tts` — Synthesize calm Hindi/Hinglish WAV speech via `gemini-3.8-flash-lite-tts`.

---

## Database Schema Reference (PostgreSQL / Supabase)

The live prototype runs with zero-signup on-device browser persistence paired with the Express backend. A complete PostgreSQL / Supabase relational schema (`users`, `cases`, `evidence`, `complaints`, `followups`) is provided in `docs/schema.sql` for multi-device production deployment.

---

## Setup & Running Locally

1. Configure environment variables based on `.env.example` (`GEMINI_API_KEY`).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start development server (Express + Vite on port 3000):
   ```bash
   npm run dev
   ```
4. Build for production:
   ```bash
   npm run build
   npm start
   ```

---

## Basic Test Plan

1. **Language-First Onboarding**: Launch app -> select Hindi or Hinglish -> verify greeting plays aloud -> tap Continue without registration.
2. **Recording Consent Gate**: Tap central microphone -> verify consent modal explains what/why/where before capturing audio -> accept consent.
3. **Live & Demo Voice Capture**: Speak or trigger Demo Step 1 (*"Shield, mujhe loan app wale dhamki de rahe hain. Woh mere contacts ko call karne ki baat kar rahe hain."*) -> verify progressive transcript, Threat & Contact-shaming detection, and *"Kya maine aapki baat sahi samjhi?"* confirmation.
4. **Original + Edited Preservation**: Click *Edit karo*, modify a word, confirm -> verify Evidence Timeline shows edited text with toggle to view original transcript.
5. **Complaint Generation & Read-Back**: Say *"Complaint likho."* -> verify all 3 drafts generate -> click *Read Aloud* -> verify *"Kya yeh complaint sahi hai?"* -> apply voice/text edit *"Isko thoda formal banao."*.
6. **Contact Shield**: Say *"Mere contacts ko warning message taiyar karo."* -> verify consent checkbox is required before simulated send and Copy/Share works.
7. **Emotional Crisis Guard**: Type/speak a distress phrase -> verify routine complaint flow stops immediately and Tele-MANAS (`14416`) & ERSS (`112`) appear.
8. **Disguise Mode & PIN Lock**: Set a 4-digit PIN in Privacy & Security -> tap *Quick Exit* -> verify functional Daily Khata Calculator appears -> unlock with PIN.
9. **Offline & Text Fallback**: Disable network -> submit typed account -> verify offline banner & local draft preservation -> reconnect and verify sync button.

---

## Target Performance Metrics

*(Measured during live testing; listed as engineering targets)*

- **Speech Recognition Latency**: Target `< 500 ms` interim display (Web Speech API); `< 2.5 s` for Gemini audio fallback clips.
- **Complaint Generation Time**: Target `< 4.0 s` to generate all 3 structured complaint drafts.
- **Transcript Correction Rate**: Target `< 15%` manual edits needed on Hinglish/Indian-accented accounts.
- **Voice-Command Completion Rate**: Target `> 90%` accurate routing across the 6 primary voice commands.
- **Steps to Prepare a Complaint**: Target `≤ 3` voice interactions (Speak account -> Confirm -> *"Complaint likho"*).
