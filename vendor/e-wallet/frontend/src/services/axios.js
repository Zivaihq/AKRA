import axios from "axios";

const instance = axios.create({ baseURL: "/api/v1" });
instance.defaults.headers.common["Content-Type"] = "application/json";

export default instance;
