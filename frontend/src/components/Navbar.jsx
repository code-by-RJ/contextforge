import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await logout();
    } catch {
      // even if the server call fails, still clear the local session and navigate away
    } finally {
      navigate("/login");
    }
  };

  return (
    <nav className="border-b border-neutral-800 px-6 py-4 flex justify-between items-center">
      <Link to="/" className="font-bold text-accent text-lg">
        &lt;/ContextForge&gt;
      </Link>
      {user && (
        <div className="flex items-center gap-4 text-sm text-neutral-300">
          <span>{user.name}</span>
          <button onClick={handleLogout} className="text-neutral-400 hover:text-accent">
            Logout
          </button>
        </div>
      )}
    </nav>
  );
}