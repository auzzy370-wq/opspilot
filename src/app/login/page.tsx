import { AuthForm } from "@/components/auth-form";

export default function LoginPage() {
  return (
    <div className="grid min-h-screen place-items-center px-4">
      <AuthForm
        mode="login"
        demoAccounts={[
          { label: "Owner", email: "owner@demo.opspilot", password: "demo-password" },
          { label: "Agent", email: "agent@demo.opspilot", password: "demo-password" },
          { label: "Viewer (read-only)", email: "viewer@demo.opspilot", password: "demo-password" },
        ]}
      />
    </div>
  );
}
