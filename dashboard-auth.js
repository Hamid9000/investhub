import { initializeAuth, LOGIN_URL } from "./auth-client.js";

const client = initializeAuth();
const status = document.getElementById("gate-status");
const screen = document.getElementById("authenticated-app");

async function render() {
  try {
    const { data, error } = await client.auth.getUser();
    if (error || !data?.user) {
      location.replace(LOGIN_URL);
      return;
    }
    const user = data.user;
    const name = user.user_metadata?.full_name || user.user_metadata?.name || user.email || "Member";
    document.getElementById("profile-name").textContent = name;
    document.getElementById("profile-email").textContent = user.email || "Authenticated account";
    document.getElementById("account-button").textContent = name.trim().slice(0, 2).toUpperCase() || "U";
    document.getElementById("signout-button").addEventListener("click", async () => {
      const { error } = await client.auth.signOut();
      if (error) {
        document.getElementById("profile-message").textContent = "Logout failed; please try again.";
      } else {
        location.replace(LOGIN_URL);
      }
    });
    status.hidden = true;
    screen.hidden = false;
    client.auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT") location.replace(LOGIN_URL);
    });
  } catch (error) {
    status.textContent = "Could not verify your session. Return to login and try again.";
  }
}
render();
