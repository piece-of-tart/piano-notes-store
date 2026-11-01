const admin = db.getSiblingDB("admin");
admin.auth(process.env.MONGO_INITDB_ROOT_USERNAME, process.env.MONGO_INITDB_ROOT_PASSWORD);
if (!db.hello().setName) {
  const result = rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "mongo-0.mongo:27017" }] });
  if (result.ok !== 1) quit(1);
}
if (!db.hello().isWritablePrimary || db.hello().setName !== "rs0") quit(1);
const chat = db.getSiblingDB("rocketchat");
if (!chat.getUser("chat")) {
  chat.createUser({
    user: "chat",
    pwd: process.env.APP_PASSWORD,
    roles: [{role: "readWrite", db: "rocketchat"}],
  });
}
