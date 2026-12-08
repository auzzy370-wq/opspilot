import { AuthForm } from "@/components/auth-form";

export default function RegisterPage() {
  return (
    <div className="grid min-h-screen place-items-center px-4">
      <AuthForm mode="register" />
    </div>
  );
}
