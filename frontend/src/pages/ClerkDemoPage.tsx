import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import {
  Show,
  SignInButton,
  SignUpButton,
  UserButton,
  useUser,
} from "@clerk/react";

function ClerkDemoPage() {
  const { ui } = useSiteLanguage();
  const { user } = useUser();

  return (
    <main className="auth-demo">
      <h1>{ui("Thử đăng nhập với Clerk")}</h1>

      <Show when="signed-out">
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            gap: "12px",
            marginTop: "24px",
          }}
        >
          <SignInButton mode="modal">
            <button type="button">{ui("Đăng nhập Clerk")}            </button>
          </SignInButton>

          <SignUpButton mode="modal">
            <button type="button">{ui("Đăng ký Clerk")}            </button>
          </SignUpButton>
        </div>
      </Show>

      <Show when="signed-in">
        <div style={{ marginTop: "24px" }}>
          <UserButton />

          <p style={{ marginTop: "15px" }}>{ui("Xin chào")}{" "}
            {user?.fullName ??
              user?.primaryEmailAddress?.emailAddress ??
              ui("bạn")}
            !
          </p>

          <p>{ui("Bạn đã đăng nhập bằng Clerk.")}</p>
          <p>{ui("Mã người dùng Clerk:")} {user?.id}</p>
        </div>
      </Show>
    </main>
  );
}

export default ClerkDemoPage;