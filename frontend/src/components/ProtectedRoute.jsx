import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export default function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();

  if (loading) return <p className="text-neutral-500 text-center py-10">Loading...</p>;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}
