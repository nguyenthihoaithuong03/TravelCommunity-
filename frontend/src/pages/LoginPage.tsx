import TranslatedText from "../components/TranslatedText";
import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import axiosClient from "../api/axiosClient";
import "../styles/auth.css";

interface LoginResponse {
  success: boolean;
  message: string;
  token: string;
  user: {
    id: string;
    fullName: string;
    email: string;
    role: string;
    avatarUrl: string;
  };
}

function LoginPage() {
  const { ui } = useSiteLanguage();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage("");

    try {
      setIsLoading(true);

      const response = await axiosClient.post<LoginResponse>(
        "/auth/login",
        {
          email,
          password,
        }
      );

      localStorage.setItem("token", response.data.token);
      localStorage.setItem(
        "user",
        JSON.stringify(response.data.user)
      );

      const returnTo = new URLSearchParams(location.search).get("returnTo");
      let destination = "/home";
      if (returnTo?.startsWith("/") && !returnTo.startsWith("//")) {
        const target = new URL(returnTo, window.location.origin);
        if (target.origin === window.location.origin && target.pathname !== "/login") {
          destination = target.pathname + target.search + target.hash;
        }
      }
      navigate(destination, { replace: true });
    } catch (error: any) {
      setMessage(
        error.response?.data?.message ||
          "Không thể đăng nhập tài khoản"
      );
    } finally {
      setIsLoading(false);
    }
  };

 return (
  <div className="auth-page">
    <div className="auth-container">
      <h1 className="auth-logo">Travel Community</h1>

      <h2 className="auth-title">{ui("Đăng nhập")}</h2>

      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label htmlFor="email">{ui("Email")}</label>

          <input
            id="email"
            type="email"
            value={email}
            onChange={(event) =>
              setEmail(event.target.value)
            }
            placeholder={ui("Nhập địa chỉ email")}
            required
          />
        </div>

        <div className="form-group">
          <label htmlFor="password">{ui("Mật khẩu")}</label>

          <input
            id="password"
            type="password"
            value={password}
            onChange={(event) =>
              setPassword(event.target.value)
            }
            placeholder={ui("Nhập mật khẩu")}
            required
          />
        </div>

        {message && (
          <div className="auth-message">{<TranslatedText ui text={message} />}</div>
        )}

        <button
          className="auth-button"
          type="submit"
          disabled={isLoading}
        >
          {isLoading ? ui("Đang đăng nhập...") : ui("Đăng nhập")}
        </button>
      </form>

      <p className="auth-switch">{ui("Chưa có tài khoản?")}{" "}
        <Link to="/register">{ui("Đăng ký ngay")}</Link>
      </p>
    </div>
  </div>
);
}

export default LoginPage;