import { createFileRoute } from "@tanstack/react-router";
import { SignInPage } from "#/features/auth/sign-in-page";

/** The only page reachable signed out; it loads no library data. */
export const Route = createFileRoute("/sign-in")({
	head: () => ({ meta: [{ title: "Sign in · Bedlam" }] }),
	component: SignInPage,
});
