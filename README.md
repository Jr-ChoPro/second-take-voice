# Second Take

An English phone rehearsal for the moment a client asks for more than you can deliver. Try a first answer, hear a client reaction and a coaching cue, then try again. Say “reset” for a fresh attempt or “stop” to end. No app or screen needed.

## Run
Node 22 or newer. Run `npm ci` and `npm test`. Deploy with `npm start` on an HTTPS host supporting WebSocket upgrades. Configure PUBLIC_ORIGIN (https:// plus hostname, no trailing slash), TWILIO_AUTH_TOKEN and GEMINI_API_KEY as server environment variables. Keep credentials out of git. Set the dedicated Twilio Voice number's incoming call webhook to POST /voice on that origin. Enable ConversationRelay on the account before testing.

## Call flow
Twilio signs the incoming POST. The server validates it, returns ConversationRelay TwiML and issues a single-use WebSocket URL tied to that call for 45 seconds. Use a single instance, suppress URL logging and disable caching. ConversationRelay handles speech recognition and synthesis. Final utterances go to Gemini Flash Lite. An interruption cancels outstanding generation. Each socket holds only the two most recent attempts in memory. The server limits concurrent sockets to four and each rehearsal to three minutes and ten coaching turns. These limits do not cap provider charges. Configure provider quotas and monitor usage before sharing a number.

## Privacy and testing
Use fictional details only. Twilio processes calls and Google receives the practice text. Provider retention policies apply. The app does not record audio or persist transcripts. Automated tests use a synthetic signature, local WebSocket and simulated coach. Test a live call separately, including interruptions and hangup. AI-assisted implementation.

## Practice room
Open [walkthrough.html](walkthrough.html) locally for a scripted, AI-narrated comparison. It sends no requests to our server and is separate from the phone service.

On the call, say **deadline**, **workload** or **booking** to choose a scene. **Switch** rotates scenes and clears prior answers. **Example** offers a reviewed reply. **Repeat** replays the last line. **Reset** clears the current rehearsal. **Stop** ends it.

Gemini returns short evidence spans for a boundary, alternative, check-in or overcommitment. The server verifies each span against the corresponding transcript before choosing reviewed voice lines. This prevents model-written promises from being read aloud. Classification can still miss nuance. The app is for practice, and does not change bookings, send messages or make real commitments.

The three scripted MP3 scenes use Gemini-generated dialogue, distinct from the live Twilio voice (Google Chirp 3 HD Aoede). No caller recordings are included.
