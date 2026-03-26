import { useLocation } from "react-router-dom";

const PlaceholderPage = () => {
  const location = useLocation();
  const pageName = location.pathname.slice(1).charAt(0).toUpperCase() + location.pathname.slice(2);

  return (
    <div className="flex items-center justify-center h-full">
      <h1 className="text-2xl font-medium text-content-foreground">
        {pageName}
      </h1>
    </div>
  );
};

export default PlaceholderPage;
