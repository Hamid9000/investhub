import { initializeAuth, rememberPreference, LOGIN_URL, DASHBOARD_URL, RECOVERY_URL } from "./auth-client.js";

const form = document.getElementById("auth-form");
const email = document.getElementById("email");
const password = document.getElementById("password");
const remember = document.getElementById("remember");
const heading = document.getElementById("login-heading");
const submit = document.getElementById("submit-auth");
const signup = document.getElementById("switch-signup");
const forgot = document.getElementById("forgot-password");
const google = document.getElementById("google-auth");
const status = document.getElementById("auth-status");
const recovery = new URLSearchParams(location.search).get("mode") === "recovery";
let mode = recovery ? "recovery" : "login";
let ready = false;
let currentRemember = rememberPreference();
remember.checked = currentRemember;
let client = initializeAuth(currentRemember);

function message(text, error = false) {
  status.textContent = text || "";
  status.className = error ? "auth-status error" : "auth-status";
}

function setBusy(busy) {
  submit.disabled = busy || !ready;
  signup.disabled = busy || !ready;
  forgot.disabled = busy || !ready;
  google.disabled = busy || !ready;
  submit.setAttribute("aria-busy", String(busy));
}

function setMode(next) {
  mode = next;
  const changingPassword = mode === "recovery";
  heading.textContent = changingPassword ? "Reset Password" : mode === "signup" ? "Create Account" : mode === "forgot" ? "Forgot Password" : "Login to InvestHub";
  submit.textContent = changingPassword ? "Update Password" : mode === "signup" ? "Create Account" : mode === "forgot" ? "Send Reset Email" : "Login";
  signup.textContent = mode === "login" ? "Create Account" : "Back to Login";
  email.hidden = changingPassword;
  email.disabled = changingPassword;
  email.required = !changingPassword;
  password.hidden = mode === "forgot";
  password.disabled = mode === "forgot";
  password.required = mode !== "forgot";
  password.placeholder = changingPassword ? "New Password" : "Password";
  password.autocomplete = mode === "signup" || changingPassword ? "new-password" : "current-password";
  password.minLength = mode === "signup" || changingPassword ? 8 : 1;
  google.hidden = mode !== "login";
  forgot.hidden = mode !== "login";
  remember.closest("label").hidden = changingPassword;
  document.querySelector(".separator").hidden = mode !== "login";
  password.value = "";
  message("");
}

async function chosenClient() {
  const selected = remember.checked;
  if (selected !== currentRemember) {
    await client.auth.stopAutoRefresh();
    currentRemember = selected;
    client = initializeAuth(selected);
  }
  return client;
}

function friendlyError(error) {
  if (!error) return;
  if (error.code === "provider_disabled" || /provider.*(disabled|not enabled)/i.test(error.message || "")) {
    message("Google login is not enabled in the Supabase project yet.", true);
    return;
  }
  message(error.message || "Authentication failed. Try again.", true);
}

signup.addEventListener("click", () => {
  if (mode === "recovery") { location.replace(LOGIN_URL); return; }
  setMode(mode === "login" ? "signup" : "login");
});
forgot.addEventListener("click", () => setMode("forgot"));
form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!ready) return;
  setBusy(true);
  message("Please wait…");
  try {
    const auth = (await chosenClient()).auth;
    const address = email.value.trim();
    if (mode === "login") {
      const { data, error } = await auth.signInWithPassword({ email: address, password: password.value });
      if (error) throw error;
      password.value = "";
      if (data.session) location.replace(DASHBOARD_URL);
    } else if (mode === "signup") {
      const { data, error } = await auth.signUp({
        email: address, password: password.value, options: { emailRedirectTo: LOGIN_URL }
      });
      if (error) throw error;
      password.value = "";
      if (data.session) location.replace(DASHBOARD_URL);
      else { setMode("login"); message("Check your email for the confirmation link, then sign in."); }
    } else if (mode === "forgot") {
      const { error } = await auth.resetPasswordForEmail(address, { redirectTo: RECOVERY_URL });
      if (error) throw error;
      setMode("login");
      message("If your account exists, a password reset email has been requested.");
    } else {
      const { error } = await auth.updateUser({ password: password.value });
      if (error) throw error;
      password.value = "";
      location.replace(DASHBOARD_URL);
    }
  } catch (error) {
    friendlyError(error);
  } finally {
    setBusy(false);
  }
});

google.addEventListener("click", async () => {
  if (!ready) return;
  setBusy(true);
  try {
    const auth = (await chosenClient()).auth;
    const { error } = await auth.signInWithOAuth({ provider: "google", options: { redirectTo: LOGIN_URL } });
    if (error) throw error;
  } catch (error) {
    friendlyError(error);
    setBusy(false);
  }
});

document.querySelectorAll("[data-feature]").forEach(button => {
  button.addEventListener("click", () => {
    message("QR device login is not connected yet.");
  });
});

async function start() {
  setBusy(true);
  setMode(mode);
  try {
    const { data, error } = await client.auth.getUser();
    if (data?.user && recovery) {
      ready = true;
      setMode("recovery");
    } else if (data?.user) {
      location.replace(DASHBOARD_URL);
      return;
    } else if (recovery) {
      message("Reset link is invalid or expired. Request a new reset email in the same browser.", true);
      setMode("forgot");
      message("Reset link is invalid or expired. Request a new reset email in the same browser.", true);
      ready = true;
    } else {
      ready = true;
      if (new URLSearchParams(location.search).has("error")) {
        message("Sign-in did not complete. Please try again.", true);
      }
    }
  } catch (error) {
    message("Authentication could not start. Refresh and try again.", true);
  } finally {
    setBusy(false);
  }
}
start();
