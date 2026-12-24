"""Reproduce the deletion symptom on an unmodified Mattermost build."""
import json
import secrets
import time
from lab import Lab, until


class Scenario:
    def __init__(self, lab):
        self.lab = lab
        self.api = lab.api
        self.users, self.tokens = [], []
        for name in ("drew", "priya", "ben"):
            email, pw = name+"@example.com", "M4!"+secrets.token_hex(10)
            user = self.api("POST", "/users", body=dict(email=email, username=name, password=pw))
            self.users.append(user["id"])
            self.tokens.append(self.api("POST", "/users/login", body=dict(login_id=email, password=pw)))
        admin = self.tokens[0]
        team = self.api("POST", "/teams", admin, dict(name="pilot-chat", display_name="Pilot", type="O"))["id"]
        self.team = team
        for u in self.users[1:]:
            self.api("POST", "/teams/"+team+"/members", admin, dict(team_id=team, user_id=u))
        self.rooms = {}
        self.rooms["group"] = self.channel("desk")
        self.rooms["dm"] = self.api("POST", "/channels/direct", admin, self.users[:2])["id"]

    def channel(self, name):
        admin = self.tokens[0]
        ch = self.api("POST", "/channels", admin, dict(team_id=self.team, name=name,
                      display_name=name.title(), type="O"))["id"]
        for u in self.users[1:]:
            self.api("POST", f"/channels/{ch}/members", admin, dict(user_id=u))
        return ch

    def send(self, ch, message, root=""):
        return self.api("POST", "/posts", self.tokens[0], dict(channel_id=ch, message=message, root_id=root))["id"]

    def delete(self, post):
        return self.api("DELETE", "/posts/"+post, self.tokens[0])

    def view(self, ch, who=1):
        return self.api("POST", "/channels/members/me/view", self.tokens[who], dict(channel_id=ch))

    def unread(self, ch, who=1):
        result = self.api("GET", f"/users/{self.users[who]}/channels/{ch}/unread", self.tokens[who])
        return [result["msg_count"], result["mention_count"]]

    def incident(self):
        result = {}
        self.initial = {}
        for name, ch in self.rooms.items():
            self.view(ch)
            until(lambda: self.unread(ch) == [0, 0], 8)
            post = self.send(ch, "@priya Please check" if name == "group" else "Please check")
            until(lambda: self.unread(ch) == [1, 1], 8)
            self.initial[name] = post
            before = self.unread(ch)
            self.delete(post)
            history = self.api("GET", "/channels/"+ch+"/posts", self.tokens[1])
            if post in history["order"]:
                raise AssertionError("deleted message still visible")
            time.sleep(.65)
            result[name] = dict(before=before, after_delete=self.unread(ch), still_visible=False)
        for name, ch in self.rooms.items():
            result[name]["second_read"] = self.unread(ch)
        return result


if __name__ == "__main__":
    with Lab() as lab:
        print(json.dumps(Scenario(lab).incident(), indent=2))
