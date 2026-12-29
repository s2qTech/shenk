// Local motion renderer. Only a canvas, a catalogue entry and viewing parameters enter this module.
(function (root) {
    "use strict";
    const { add, sub, dot, mul, cross, unit, clamp, mix, plane, len, poseAt, X, Y, Z } = (() => {
        const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
        const add = (a, b, t = 1) => [a[0] + b[0] * t, a[1] + b[1] * t, a[2] + b[2] * t];
        const sub = (a, b) => add(a, b, -1);
        const mul = (a, t) => [a[0] * t, a[1] * t, a[2] * t];
        const mix = (a, b, t) => add(a, sub(b, a), t);
        const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        const len = (v) => Math.sqrt(dot(v, v));
        const unit = (v) => mul(v, 1 / (len(v) || 1));
        const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        const plane = (dir, ref) => unit(add(ref, dir, -dot(ref, dir)));
        const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
        const { cos, sin, sqrt, PI } = Math;
        const tAxis = (a) => [-cos(a), sin(a), 0];
        const facing = (a) => [-sin(a), -cos(a), 0];
        function joint(a, b, ref, first, second) {
            const d = sub(b, a), u = unit(d), l = len(d);
            const k = clamp((first * first - second * second + l * l) / (2 * l), -first, first);
            return add(add(a, u, k), plane(u, ref), sqrt(Math.max(0, first * first - k * k)));
        }
        // q is a full cycle. The eccentric portion descends without resetting the
        // camera. Static positions only animate entry and release, with a real hold.
        function poseAt(id, q) {
            const is = (...names) => names.includes(id);
            const wave = sin(2 * PI * q), f = .5 - .5 * cos(2 * PI * q);
            const hold = .5 - .5 * cos(PI * clamp(Math.min(q, 1 - q) / .28));
            let hip = [0, 95.7, 0], ang = PI / 2, across = Z, wall = 0, bench, seat, headTilt = 0;
            const press = is('wallpush', 'counter', 'benchpush', 'kneepush', 'push', 'widepush', 'narrowpush', 'plank', 'high', 'kneeling', 'shouldertap', 'climb', 'kneeclimb', 'inclinehold', 'forearmreach');
            const fore = is('plank', 'kneeling', 'forearmreach');
            const kneel = is('kneepush', 'kneeling');
            const incline = is('counter', 'benchpush', 'inclinehold');
            const wallPress = id === 'wallpush';
            const squat = is('squat', 'half', 'sumo', 'chair', 'goblet', 'squatpause', 'squatarm');
            const lunge = is('split', 'lunge', 'splitdb');
            const atWall = is('wallsit', 'wallslide');
            const bent = is('hinge', 'row', 'rdl', 'flyback');
            const lying = is('bridge', 'bridgehold', 'deadbug', 'hollow', 'heel', 'singlebridge', 'floorpress', 'pullover', 'marchbridge');
            const quad = is('bird', 'cat', 'armreach', 'legreach', 'quadruped');
            const walk = is('walk', 'march', 'run', 'knee', 'brisk', 'step', 'jack', 'raiseheel');
            const sidelying = is('side', 'sideleg');
            const height = id === 'benchpush' ? 46 : 80;
            // Keep one contact point on the toe throughout a push. The ankle
            // travels with the rest of the body during the descent.
            const roll = 1.12 + (is('push', 'widepush', 'narrowpush', 'benchpush', 'counter') ? .34 * f : 0);
            const toe = [68.2 + 19.7 * cos(roll) - 5.35 * sin(roll), 19.7 * sin(roll) + 5.35 * cos(roll), 0];
            const pivot = kneel ? [26, 5.45, 0] : wallPress ? [46, 9.2, 0] : toe;
            const r = kneel ? 44 : 87;
            if (press) {
                ang = fore ? .112 : wallPress ? 1.293 - f * .228 : incline ? (height === 80 ? .944 : .645) - (id === 'inclinehold' ? 0 : f * .238) : kneel ? .617 - f * .431 : is('high', 'shouldertap', 'climb', 'kneeclimb') ? .299 : (id === 'widepush' ? .282 : .294) * (1 - f) + f * .029;
                if (id === 'kneeling')
                    ang = .319;
                hip = add(pivot, tAxis(ang), r);
                if (wallPress)
                    wall = -53;
                if (incline)
                    bench = [height === 80 ? -47 : -66, height, 82];
            }
            else if (atWall) {
                wall = 26;
                hip = [12.6, 83.6 - (id === 'wallsit' ? hold : f) * 30, 0];
                ang = 1.57;
            }
            else if (squat) {
                const depth = id === 'squatpause' ? hold : f;
                const wide = id === 'sumo';
                hip = [(wide ? 10 : 20) * depth, (wide ? 93 : 95.4) - (id === 'half' ? 17 : id === 'chair' ? 39 : 41) * depth, 0];
                ang -= depth * (wide ? .25 : .50);
                if (id === 'chair')
                    seat = [31, 45, 46];
            }
            else if (lunge) {
                hip = [0, 85 - 29 * f, 0];
                ang -= .11 * f;
            }
            else if (bent) {
                const p = id === 'row' || id === 'flyback' ? .86 : f;
                hip = [21 * p, 95.4 - p * 12.4, 0];
                ang -= p * 1.29;
            }
            else if (is('calf', 'calfwall')) {
                hip[1] += 6.6 * f;
                hip[0] -= 5.7 * f;
                if (id === 'calfwall') {
                    wall = -60;
                    ang = 1.47;
                }
            }
            else if (lying) {
                const v = is('bridge', 'singlebridge') ? f : id === 'bridgehold' ? hold : id === 'marchbridge' ? .98 : 0;
                ang = PI + .50 * v;
                hip = add([32, 11.9, 0], tAxis(ang), -54);
                headTilt = -.5 * v - .115;
            }
            else if (quad) {
                hip = [27, 49, 0];
                ang = (id === 'cat' ? .15 + .072 * f : .234);
                headTilt = id === 'cat' ? .2 - .85 * f : .09;
            }
            else if (sidelying) {
                hip = [9, id === 'side' ? 39 : 16.7, 0];
                ang = id === 'side' ? .29 : .16;
                across = [sin(ang), cos(ang), 0];
            }
            else if (walk) {
                hip = [0, id === 'jack' ? 93 : 94.8 - 1.1 * Math.abs(wave), id === 'step' ? wave * 13 : 0];
                if (id === 'run' || id === 'brisk')
                    ang -= .16;
            }
            else if (id === 'bike') {
                hip = [15, 83, 0];
                ang -= .61;
                seat = [18, 73, 14];
            }
            else if (id === 'stretch') {
                hip = [31, 19, 0];
                ang = .1;
            }
            else if (id === 'wallangel') {
                hip = [14, 93, 0];
                wall = 26;
            }
            else if (id === 'rotation') {
                across = [sin(wave * .65), 0, cos(wave * .65)];
            }
            else if (id === 'hip') {
                hip = [sin(2 * PI * q) * 9, 92, cos(2 * PI * q) * 8];
                ang += .11 * wave;
            }
            else if (id === 'ankle')
                hip[1] = 93;
            const up = tAxis(ang);
            const front = unit(cross(across, up));
            const head = sidelying ? up : tAxis(ang + headTilt);
            const look = unit(cross(across, head));
            const shoulders = add(hip, up, press || quad || lying || sidelying ? 53 : 49.6);
            const limbs = [];
            for (const s of [-1, 1]) {
                const h = add(hip, sidelying ? across : Z, s * 9.6), sh = add(shoulders, across, s * 19);
                let a = [0, 9.2, 11 * s], k, foot = 0;
                let w = add(sh, [0, -55, 3 * s]), e, finger = [0, -1, 0], side = Z, weight = false;
                let elbow = [1, -.1, .25 * s], knee = [-1, 0, 0];
                const alt = wave * s, raised = Math.max(0, alt) ** 2;
                if (press) {
                    if (kneel) {
                        k = add(pivot, Z, 9.6 * s);
                        a = add(k, [42.94, 2.35, 0]);
                        foot = PI;
                    }
                    else {
                        a = add(pivot, Z, 9.6 * s);
                        k = mix(h, a, 44 / 87);
                        foot = wallPress ? 0 : roll;
                    }
                    if (wallPress) {
                        w = [wall + 4, 141, 23 * s];
                        elbow = [0, -1, .57 * s];
                        finger = Y;
                    }
                    else if (fore) {
                        e = [sh[0], 4.87, 19 * s];
                        w = [sh[0] - 26, 4.1, 19 * s];
                        finger = [-1, 0, 0];
                        if (id === 'forearmreach' && s > 0) {
                            w = add(w, [-23 * f, 34 * f, 4 * f]);
                            e = undefined;
                            elbow = [0, -1, .2];
                        }
                    }
                    else {
                        const handZ = id === 'widepush' ? 34 : id === 'narrowpush' ? 15 : 24;
                        w = incline ? [bench[0] + 9, height + 4.6, s * handZ] : [kneel ? -46 : is('high', 'shouldertap', 'climb') ? -62 : -54, 4.6, s * handZ];
                        finger = [-1, 0, 0];
                        elbow = [1, incline ? -.81 : 0, s * (id === 'narrowpush' ? .26 : .57)];
                        if (id === 'shouldertap' && raised > 0) {
                            w = mix(w, add(shoulders, [-.9, -9.65, -9 * s]), raised);
                            elbow = [1 - 1.12 * raised, -raised, .56 * s];
                            w[0] -= 10 * sin(raised * PI);
                            finger = unit([-1, raised * .48, -3 * s * raised]);
                            side = unit([-3 * raised * s, 0, 1]);
                        }
                        if (is('climb', 'kneeclimb') && raised > 0) {
                            k = add(h, unit([-cos(1.37 * (1 - raised)), -sin(1.37 * (1 - raised)), .12 * s]), 44);
                            k = mix(mix(h, a, 44 / 87), add(h, [-38, -19, 8 * s]), raised);
                            k = add(h, unit(sub(k, h)), 44);
                            if (k[1] < 9)
                                k = add(h, [-sqrt(44 ** 2 - (h[1] - 9) ** 2), 9 - h[1], 0]);
                            a = add(k, [42, 9, 0]);
                            foot = 1.23;
                        }
                    }
                }
                else if (atWall) {
                    a = [-31.4, 9.2, s * 13];
                    w = add(sh, [-56, -5, s * 1.5]);
                    elbow = [0, -1, s * .6];
                    finger = [-1, 0, 0];
                }
                else if (squat || lunge) {
                    if (lunge) {
                        if (s > 0)
                            a = [-29, 9.2, 12];
                        else {
                            a = [36, 21, -12];
                            foot = 1.1;
                        }
                    }
                    else {
                        a[2] = s * (id === 'sumo' ? 27 : 16);
                        knee = [-1, 0, id === 'sumo' ? s * .47 : s * .12];
                    }
                    if (id === 'goblet') {
                        w = add(shoulders, [-20, -10, s * 7]);
                        finger = Y;
                        elbow = [0, -1, s * .48];
                        weight = true;
                    }
                    else if (id === 'splitdb') {
                        weight = true;
                        w = add(sh, [0, -56, s * 3]);
                    }
                    else if (id === 'lunge') {
                        w = add(h, [-7, 8, s * 7]);
                        elbow = [1, 0, s * .65];
                        finger = unit([-.48, -1, s * .08]);
                        side = X;
                    }
                    else {
                        const u = id === 'squatarm' ? -.3 + f * 1.37 : -1.25 + 1.22 * (lunge ? .8 : f);
                        w = add(sh, [-56 * cos(u), 56 * sin(u), -2 * s]);
                        finger = unit(sub(w, sh));
                        elbow = [0, -1, .2 * s];
                    }
                }
                else if (is('calf', 'calfwall')) {
                    const b = f * .42;
                    a = [-18 + 18 * cos(b) - 7.3 * sin(b), 2.2 + 18 * sin(b) + 7 * cos(b), 11 * s];
                    foot = b;
                    if (id === 'calfwall') {
                        w = [wall + 4, 129, 22 * s];
                        finger = Y;
                        elbow = [0, -1, s];
                    }
                }
                else if (bent) {
                    if (id === 'row') {
                        w = add(sh, [19 * f, -55 + 27 * f, 4 * s]);
                        weight = true;
                    }
                    else if (id === 'flyback') {
                        w = add(sh, [5, -55 * cos(f * 1.43), s * 55 * sin(f * 1.43)]);
                        weight = true;
                        elbow = [1, -.1, 0];
                    }
                    else if (id === 'rdl') {
                        weight = true;
                    }
                    else {
                        w = add(h, [-10, 4, s * 9]);
                        elbow = [1, 0, s * .65];
                        finger = unit([-.48, -1, s * .08]);
                        side = X;
                    }
                }
                else if (lying) {
                    a = [-64, 9.2, s * 13];
                    knee = Y;
                    w = [sh[0] - 54.6, 4.23, sh[2] + 13 * s];
                    finger = [-1, 0, 0];
                    elbow = [.38, -.5, s * 3];
                    if (is('deadbug', 'hollow', 'heel') || (id === 'singlebridge' && s > 0) || id === 'marchbridge') {
                        const t = id === 'singlebridge' ? 1 : id === 'hollow' ? f : raised;
                        const turn = id === 'singlebridge' ? .96 : id === 'marchbridge' ? .3 + .45 * t : id === 'heel' ? .823 * t : 1.3 * t;
                        k = add(h, [-44 * sin(turn), 44 * cos(turn), 0]);
                        const bend = id === 'singlebridge' ? .61 : id === 'heel' ? -.823 * t : id === 'marchbridge' ? -.55 : -.17 * t;
                        a = add(k, [-43 * cos(bend), 43 * sin(bend), 0]);
                        foot = id === 'heel' ? -1.39 + .84 * t : id === 'singlebridge' ? -1.68 : -1.24 + Math.min(turn, .27);
                    }
                    if (id === 'deadbug') {
                        const t = Math.max(0, -alt) ** 2 * 1.42;
                        w = add(sh, [56 * sin(t), 56 * cos(t), 0]);
                        finger = unit(sub(w, sh));
                        elbow = [-1, 0, s * .3];
                    }
                    if (id === 'floorpress') {
                        const low = add(sh, [-16, 19, s * 26]);
                        w = mix(low, add(sh, [-1, 56.94, 0]), f);
                        elbow = [-.57, 0, s];
                        weight = true;
                        finger = Y;
                    }
                    if (id === 'pullover') {
                        w = add(sh, [52 * sin(1.51 * f), 52 * cos(1.51 * f), -10 * s]);
                        weight = true;
                        elbow = [-1, 0, s];
                    }
                }
                else if (quad) {
                    k = [27, 5.55, 9.6 * s];
                    a = [69.94, 7.8, 9.6 * s];
                    foot = PI;
                    w = [sh[0], 4.6, 19 * s];
                    finger = [-1, 0, 0];
                    if (is('bird', 'armreach') && s > 0) {
                        const b = 1.59 * f;
                        w = add(sh, [-56.92 * sin(b), -(sh[1] - 4.6) * cos(b), 0]);
                        finger = unit([-1, f * .08, 0]);
                        elbow = [1, -1, .2];
                    }
                    if (is('bird', 'legreach') && s < 0) {
                        const b = f * 1.55;
                        k = add(h, [43.45 * sin(b), -43.45 * cos(b), 0]);
                        a = add(k, [42.94, 2.25, 0]);
                        foot = PI - .15 * f;
                    }
                }
                else if (sidelying) {
                    a = add(h, up, -87);
                    k = add(h, up, -44);
                    knee = [0, 1, 0];
                    if (id === 'sideleg') {
                        const b = s > 0 ? .598 * f : -.014;
                        const axis = [cos(b), sin(b), 0];
                        k = add(h, axis, 44);
                        a = add(k, axis, 43);
                    }
                    if (s < 0 && id === 'sideleg') {
                        e = add(sh, [-28, -2, 13]);
                        w = add(e, [14, 17, -13]);
                        finger = unit([-.7, .5, -.5]);
                        side = Z;
                    }
                    else if (s < 0) {
                        e = [sh[0], 4.86, sh[2]];
                        w = add(e, Z, 26);
                        finger = Z;
                        side = X;
                    }
                    else if (id === 'sideleg') {
                        w = [-19, 4.6, 29];
                        elbow = [1, 0, .76];
                        finger = unit([-.22, 0, 1]);
                        side = X;
                    }
                    else {
                        w = add(sh, across, 56.97);
                        elbow = [0, 0, -1];
                        finger = across;
                        side = X;
                    }
                }
                else if (walk) {
                    const stride = is('walk', 'brisk', 'run');
                    const t = id === 'knee' ? 1.42 : id === 'march' ? .83 : 1.07;
                    if (stride) {
                        a = [(id === 'run' ? 29 : id === 'brisk' ? 21 : 16) * alt, 9.2 + Math.max(0, s * cos(q * PI * 2)) * (id === 'run' ? 19 : 6) + 3 * alt * alt, s * 10];
                        foot = .3 * alt;
                    }
                    else if (id === 'jack' || id === 'step') {
                        a[2] += id === 'jack' ? s * 19 * f : s * 22 * raised;
                    }
                    else if (raised) {
                        k = add(h, [-44 * sin(t * raised), -44 * cos(t * raised), 0]);
                        a = add(k, [id === 'raiseheel' ? 39 * raised : 0, -43 * sqrt(1 - (id === 'raiseheel' ? .91 * raised : 0) ** 2), 0]);
                    }
                    if (id === 'jack') {
                        w = add(sh, [0, -56 * cos(f * 2.91), s * 56 * sin(f * 2.91)]);
                        elbow = [-1, 0, s];
                    }
                    else {
                        const t = (stride ? alt : -alt) * .55;
                        e = add(sh, [-31 * sin(t), -31 * cos(t), s]);
                        w = add(e, [-26 * cos(t), 26 * sin(t), s]);
                        finger = unit(sub(w, e));
                        side = Y;
                    }
                }
                else if (id === 'stretch') {
                    k = [-10, 6, 13 * s];
                    a = [33, 7, 13 * s];
                    foot = PI;
                    w = [sh[0] - 54, 4.2, 19 * s];
                    finger = [-1, 0, 0];
                }
                else if (id === 'bike') {
                    a = [-4 + 16 * s * cos(q * 2 * PI), 27 + 16 * alt, s * 10];
                    knee = [-1, 1, 0];
                    w = [-58, 102, 19 * s];
                }
                else if (is('curl', 'hammer')) {
                    weight = true;
                    e = add(sh, [0, -31, s * 2]);
                    w = add(e, [-26 * sin(.14 + 2.37 * f), -26 * cos(.14 + 2.37 * f), 0]);
                }
                else if (is('press', 'wallangel', 'yraise')) {
                    if (id === 'wallangel')
                        a[0] = -8;
                    weight = id === 'press';
                    elbow = [0, 0, s];
                    w = add(sh, [-2, id === 'yraise' ? -50 + 94 * f : 9 + 45 * f, s * (id === 'yraise' ? 25 : 26 - 24 * f)]);
                    finger = Y;
                    side = X;
                }
                else if (is('lateral', 'frontraise', 'armcircle', 'shoulder', 'pull', 'chest')) {
                    if (id === 'lateral' || id === 'frontraise') {
                        weight = true;
                        w = add(sh, [id === 'lateral' ? 0 : -54 * sin(1.57 * f), -54 * cos(1.57 * f), s * (id === 'lateral' ? 54 * sin(1.57 * f) : 1)]);
                    }
                    else if (id === 'pull' || id === 'chest') {
                        w = add(sh, [-55 * cos(1.5 * f), -4, s * 55 * sin(1.5 * f)]);
                        finger = unit(sub(w, sh));
                        elbow = [0, -1, s * .2];
                    }
                    else if (id === 'armcircle') {
                        w = add(sh, [12 * wave, 12 * cos(2 * PI * q), s * 55]);
                        finger = mul(Z, s);
                        side = X;
                    }
                    else {
                        sh[1] += 3 * wave;
                        sh[0] += 3 * cos(q * PI * 2);
                        w = add(sh, [1, -56, s * 2]);
                    }
                }
                else if (is('rotation', 'breath')) {
                    w = add(shoulders, [-19, -13 + 4 * f, s * 4]);
                    elbow = [0, -1, s];
                    finger = mul(Z, -s);
                    side = X;
                }
                else if (id === 'calfwall') {
                    w = [wall + 4, 129, 22 * s];
                    finger = Y;
                    elbow = [0, -1, s];
                }
                else if (id === 'hip' || id === 'ankle') {
                    w = add(h, [-7, 7, 8 * s]);
                    finger = unit([-.48, -1, s * .12]);
                    side = X;
                    if (id === 'ankle' && s > 0) {
                        a = [-26, 26, 12];
                        foot = wave * .65;
                    }
                }
                const elbowPoint = e || joint(sh, w, elbow, 31, 26);
                if (weight)
                    finger = unit(sub(w, elbowPoint));
                if (is('pull', 'chest', 'squat', 'half', 'sumo', 'chair', 'split')) {
                    finger = unit(sub(w, elbowPoint));
                    if (is('pull', 'chest'))
                        side = unit([s * sin(1.5 * f), 0, cos(1.5 * f)]);
                }
                limbs.push({ s, h, k: k || joint(h, a, knee, 44, 43), a, foot, sh, e: elbowPoint, w, finger, side, weight });
            }
            return { id, hip, up, front, across, limbs, wall, bench, seat, head, look };
        }
        ;
        return { add, sub, dot, mul, cross, unit, clamp, mix, plane, len, poseAt, X, Y, Z };
    })();
    const { cos, sin, PI, max, min, abs, round } = Math;
    const TAU = PI * 2;
    // Directional studio lighting on a neutral anatomy model. Build the
    // diffuse and specular ramps once per material, outside the pixel loop.
    const silver = 0xc9c4bf, highlight = 0xfa7949, ash = 0x443e40, soles = 0x77717a;
    const ramps = new Map();
    function paintSet(c) {
        const old = ramps.get(c);
        if (old)
            return old;
        const a = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
            const k = i / 174, spec = 26 * Math.max(0, k - 1) * 2;
            const channel = (n, b) => min(255, max(0, round(n * k + spec + b * (1 - min(1, k)))));
            a[i] = (0xff000000 | (channel(c & 255, 24) << 16) | (channel((c >> 8) & 255, 10) << 8) | channel(c >> 16, 7)) >>> 0;
        }
        ramps.set(c, a);
        return a;
    }
    const zones = {
        press: ['胸肌 · 肱三头肌', 'wallpush counter push benchpush kneepush widepush narrowpush floorpress'],
        core: ['腹部', 'plank high kneeling inclinehold shouldertap climb bird armreach legreach deadbug heel hollow side'],
        quad: ['大腿前侧', 'squat half chair wallslide wallsit sumo goblet split splitdb lunge'],
        hip: ['臀部', 'bridge singlebridge sideleg'],
        hinge: ['大腿后侧', 'hinge rdl'],
        calf: ['小腿后侧', 'calf calfwall'],
        back: ['背部', 'row pull flyback'],
        delts: ['肩部', 'press lateral frontraise'],
        curl: ['肱二头肌', 'curl']
    };
    function muscleZone(id) {
        return Object.keys(zones).find(k => zones[k][1].split(' ').includes(id)) || '';
    }
    function muscleLabel(id) {
        const tag = muscleZone(id);
        return tag ? zones[tag][0] : '';
    }
    const presets = new Map();
    function framing(id) {
        if (presets.has(id))
            return presets.get(id);
        const all = [];
        for (const f of [0, .125, .25, .375, .5, .75]) {
            const r = poseAt(id, f);
            const head = add(add(r.hip, r.up, 59), r.head, 31);
            all.push(head, add(head, r.front, 17));
            for (const l of r.limbs)
                all.push(l.k, l.h, l.sh, l.e, l.w, add(l.w, l.finger, l.weight ? 12 : 17), l.a, add(l.a, [-cos(l.foot), -sin(l.foot), 0], 18));
        }
        const lo = [0, 0, 0], hi = [0, 0, 0];
        for (let k = 0; k < 3; k++) {
            lo[k] = min(...all.map(v => v[k]));
            hi[k] = max(...all.map(v => v[k]));
        }
        const result = [mix(lo, hi, .5), ...all];
        presets.set(id, result);
        return result;
    }
    // A software z buffer keeps the same live orbit and contact geometry available in
    // embedded browsers without WebGL. Only the figure is rasterised, no video.
    function createRenderer(canvas) {
        const width = canvas.width, height = canvas.height, mini = width <= 420;
        const ctx = canvas.getContext('2d');
        const layer = document.createElement('canvas');
        layer.width = width;
        layer.height = height;
        const paint = layer.getContext('2d');
        const pixels = paint.createImageData(width, height), rgba = new Uint32Array(pixels.data.buffer), zbuf = new Float32Array(width * height);
        let highlightOn = true;
        let sx = X, sy = Y, sz = Z, origin = [0, 0, 0], scale = 1;
        const project = (v) => {
            const x = v[0] - origin[0], y = v[1] - origin[1], z = v[2] - origin[2];
            return [width * .5 + scale * (x * sx[0] + z * sx[2]), height * .505 - scale * (x * sy[0] + y * sy[1] + z * sy[2]), x * sz[0] + y * sz[1] + z * sz[2]];
        };
        function faceTriangle(a, b, c, col) {
            const x0 = max(0, Math.ceil(min(a[0], b[0], c[0]))), x1 = min(width - 1, Math.floor(max(a[0], b[0], c[0])));
            const y0 = max(0, Math.ceil(min(a[1], b[1], c[1]))), y1 = min(height - 1, Math.floor(max(a[1], b[1], c[1])));
            if (x1 < x0 || y1 < y0)
                return;
            const p = b[0] - a[0], q = b[1] - a[1], r = c[0] - a[0], s = c[1] - a[1];
            const denom = p * s - q * r;
            if (abs(denom) < .00001)
                return;
            const palette = paintSet(col), warm = paintSet(highlight);
            const heat = a[4] || 0, dh = (b[4] || 0) - heat, ch = (c[4] || 0) - heat;
            const du = s / denom, dv = -q / denom, db = b[2] - a[2], dc = c[2] - a[2], lb = b[3] - a[3], lc = c[3] - a[3];
            for (let y = y0; y <= y1; y++) {
                let u = ((x0 - a[0]) * s - (y - a[1]) * r) / denom, v = ((y - a[1]) * p - (x0 - a[0]) * q) / denom;
                for (let x = x0, j = y * width + x; x <= x1; x++, j++, u += du, v += dv) {
                    if (u < -.0001 || v < -.0001 || u + v > 1.0001)
                        continue;
                    const z = a[2] + db * u + dc * v;
                    if (z < zbuf[j])
                        continue;
                    const l = a[3] + lb * u + lc * v;
                    zbuf[j] = z;
                    const i = min(255, max(0, round(l * 174))), p = palette[i];
                    const h = heat + u * dh + v * ch;
                    if (h <= 0) {
                        rgba[j] = p;
                        continue;
                    }
                    const t = clamp(h), m = round(256 * t * t * (3 - 2 * t)), k = 256 - m, w = warm[i];
                    rgba[j] = 0xff000000 | ((((p & 0xff00ff) * k + (w & 0xff00ff) * m) >>> 8) & 0xff00ff) | ((((p & 0xff00) * k + (w & 0xff00) * m) >>> 8) & 0xff00);
                }
            }
        }
        function vertex(v, n, ao) {
            const [x, y, z] = project(v);
            const eye = abs(dot(n, sz)), key = dot(n, sx) * -.48 + dot(n, sy) * .72 + dot(n, sz) * .51;
            const glint = max(0, dot(n, sy) * .47 - dot(n, sx) * .27 + dot(n, sz) * .84);
            const l = (.56 + .43 * key + .135 * max(0, n[1]) + .125 * (1 - eye) ** 3 + .09 * glint ** 15 + .075 * max(0, dot(n, sx) - .18)) * ao;
            return [x, y, z, clamp(l * .9 + .135, .34, 1.28)];
        }
        function body(start, end, axis, profile, color, segments = mini ? 10 : 18, shade = 1) {
            const d = sub(end, start), dist = len(d);
            if (dist < .01)
                return;
            const up = mul(d, 1 / dist);
            const u = plane(up, abs(dot(up, axis)) > .992 ? (abs(up[0]) > .9 ? Y : X) : axis), v = cross(up, u);
            let prev = [];
            for (let i = 0; i < profile.length; i++) {
                const [t, r, w = r, offset = 0] = profile[i];
                const row = [], center = add(add(start, d, t), u, offset);
                const before = profile[max(0, i - 1)], after = profile[min(profile.length - 1, i + 1)];
                const slope = (before[1] - after[1]) / (dist * (after[0] - before[0]));
                for (let j = 0; j < segments; j++) {
                    const x = cos(TAU * j / segments), y = sin(TAU * j / segments);
                    const normal = unit(add(add(mul(u, x), v, y * (r && w ? r / w : 1)), up, slope));
                    row.push(vertex(add(add(center, u, x * r), v, y * w), normal, shade));
                }
                if (i)
                    for (let j = 0; j < segments; j++) {
                        const k = (j + 1) % segments;
                        faceTriangle(prev[j], row[j], row[k], color);
                        faceTriangle(prev[j], prev[k], row[k], color);
                    }
                prev = row;
            }
        }
        function oval(center, axis, length, r, w, col, ref = Z, shade = 1) {
            const profile = [], n = mini ? 6 : 9;
            for (let i = 0; i <= n; i++) {
                const h = sin(PI * i / n);
                profile.push([.5 - .5 * cos(PI * i / n), w * h, r * h]);
            }
            body(add(center, axis, -length), add(center, axis, length), ref, profile, col, mini ? 9 : 14, shade);
        }
        function pin(a, b, r, col) {
            body(a, b, Z, [[0, .06], [.02, r], [.98, r], [1, .05]], col, mini ? 6 : 10);
        }
        function box(center, size, col) {
            const pts = Array.from({ length: 8 }, (_, i) => [center[0] + (i & 1 ? .5 : -.5) * size[0], center[1] + (i & 2 ? .5 : -.5) * size[1], center[2] + (i & 4 ? .5 : -.5) * size[2]]);
            for (const [i, j, k, l, n] of [[0, 1, 3, 2, mul(Z, -1)], [4, 5, 7, 6, Z], [2, 3, 7, 6, Y], [0, 1, 5, 4, mul(Y, -1)], [0, 2, 6, 4, mul(X, -1)], [1, 3, 7, 5, X]]) {
                const a = vertex(pts[i], n, 1), b = vertex(pts[j], n, 1), c = vertex(pts[k], n, 1), d = vertex(pts[l], n, 1);
                faceTriangle(a, b, c, col);
                faceTriangle(a, c, d, col);
            }
        }
        function poly(points, fill, edge = '') {
            ctx.beginPath();
            points.forEach((v, i) => { const p = project(v); if (i)
                ctx.lineTo(p[0], p[1]);
            else
                ctx.moveTo(p[0], p[1]); });
            ctx.closePath();
            ctx.fillStyle = fill;
            ctx.fill();
            if (edge) {
                ctx.strokeStyle = edge;
                ctx.lineWidth = max(1, width / 650);
                ctx.stroke();
            }
        }
        function shadow(v, r, opacity) {
            const [x, y] = project([v[0], .1, v[2]]);
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(scale * r, scale * r * (.12 + sy[1] * .10 + abs(sz[1]) * .72));
            const g = ctx.createRadialGradient(0, 0, .01, 0, 0, 1);
            g.addColorStop(0, 'rgba(40,32,30,' + opacity + ')');
            g.addColorStop(1, 'rgba(40,32,30,0)');
            ctx.fillStyle = g;
            ctx.fillRect(-1, -1, 2, 2);
            ctx.restore();
        }
        function surface(r, detail) {
            const c = r.hip[0];
            const standing = r.hip[1] > 64;
            const w = standing ? 53 : 97;
            if (!mini || !standing)
                poly([[c - w, 0, -39], [c + w, 0, -39], [c + w, 0, 39], [c - w, 0, 39]], 'rgba(133,129,146,.105)', 'rgba(112,112,131,.085)');
            if (r.wall) {
                const x = r.wall, h = x < 0 ? 190 : r.id === 'wallangel' ? 214 : 165;
                const back = sz[0] * x > 0;
                if (detail && x < 0) {
                    ctx.fillStyle = '#e4dfd857';
                    ctx.fillRect(0, 0, width, height);
                }
                else {
                    poly([[x, 0, -45], [x, h, -45], [x, h, 45], [x, 0, 45]], back ? '#95887a1d' : '#cdc6bc9e', '#b7ad9f8a');
                    for (const y of [h * .25, h * .5, h * .75])
                        poly([[x, y, -45], [x, y + .38, -45], [x, y + .38, 45], [x, y, 45]], '#ffffffa8');
                    poly([[x, 0, 45], [x, h, 45], [x + Math.sign(x) * 2, h, 45], [x + Math.sign(x) * 2, 0, 45]], '#b6b0a693');
                }
                if (x < 0)
                    for (const l of r.limbs) {
                        const [xw, yw] = project([x, l.w[1] + 7, l.w[2]]);
                        ctx.save();
                        ctx.translate(xw, yw);
                        ctx.scale(scale * (3 + 12 * abs(sz[0])), scale * 16);
                        const shade = ctx.createRadialGradient(0, .1, .04, 0, 0, 1);
                        shade.addColorStop(0, 'rgba(61,48,40,.20)');
                        shade.addColorStop(1, 'rgba(61,48,40,0)');
                        ctx.fillStyle = shade;
                        ctx.fillRect(-1, -1, 2, 2);
                        ctx.restore();
                    }
            }
            for (const prop of [r.bench, r.seat])
                if (prop) {
                    const [x, y, z] = prop, depth = r.id === 'bike' ? 22 : 44;
                    box([x, y - 2.5, 0], [depth, 5, z], 0x9c9790);
                    for (const side of [-1, 1]) {
                        box([x, y / 2 - 2, side * z * .4], [depth * .7, y - 4, 3], 0xb0ada8);
                        shadow([x, 0, side * z * .4], 31, .20);
                    }
                }
            shadow(r.hip, 62, .16);
            for (const l of r.limbs) {
                for (const v of [l.sh, l.a, l.k, l.w])
                    shadow(v, 20 + v[1] * .13, .07 + .22 * clamp(1 - v[1] / 36));
            }
        }
        function sweep(slices, count, base, contour, mark) {
            const rings = [];
            for (const b of slices) {
                const row = [];
                for (let i = 0; i < count; i++) {
                    const x = cos(i * TAU / count), y = sin(i * TAU / count);
                    const extra = contour ? contour(b.t, x, y) : 0;
                    row.push(add(add(b.c, b.u, x * (b.depth + extra)), b.v, y * (b.width + extra)));
                }
                rings.push(row);
            }
            let prev = [];
            for (let j = 0; j < rings.length; j++) {
                const before = rings[max(0, j - 1)], after = rings[min(rings.length - 1, j + 1)], row = rings[j];
                const b = slices[j], out = [];
                for (let i = 0; i < count; i++) {
                    const around = sub(row[(i + 1) % count], row[(i + count - 1) % count]);
                    const axis = sub(after[i], before[i]);
                    let n = unit(cross(around, axis));
                    if (dot(n, sub(row[i], b.c)) < 0)
                        n = mul(n, -1);
                    const vert = vertex(row[i], n, 1);
                    if (highlightOn && mark)
                        vert[4] = clamp(mark(b.t, cos(TAU * i / count), sin(TAU * i / count)), -.35, 1.19);
                    out.push(vert);
                }
                if (j)
                    for (let i = 0; i < count; i++) {
                        const k = (i + 1) % count, color = base;
                        faceTriangle(prev[i], out[i], out[k], color);
                        faceTriangle(prev[i], prev[k], out[k], color);
                    }
                prev = out;
            }
        }
        function stack(a, axis, forward, profile, color, contour, mark) {
            const u = plane(axis, forward), v = cross(axis, u);
            const sections = [];
            for (let i = 0; i < profile.length; i++) {
                const [t, d, w = d, z = 0] = profile[i], later = profile[min(i + 1, profile.length - 1)];
                sections.push({ t, c: add(add(a, axis, t), u, z), depth: d, width: w, u, v });
                if (!mini && i < profile.length - 1 && later[0] - t > 1.5) {
                    const mid = (later[0] + t) / 2;
                    sections.push({ t: mid, c: add(add(a, axis, mid), u, (z + (later[3] || 0)) / 2), depth: (d + later[1]) / 2, width: (w + (later[2] || later[1])) / 2, u, v });
                }
            }
            sweep(sections, mini ? 20 : 36, color, contour, mark);
        }
        function limb(a, b, c, preferred, arm, tag, palm) {
            const first = unit(sub(b, a)), second = unit(sub(c, b));
            const normal = cross(first, second);
            let v = len(normal) > .025 ? mul(unit(normal), arm ? 1 : -1) : unit(cross(first, preferred));
            if (len(v) < .01)
                v = plane(first, abs(dot(first, Y)) < .99 ? Y : Z);
            // u is the flexor side of the upper arm and the front of the thigh.
            const rings = arm ? [
                [-.218, .2, .22], [-.18, 3.86, 4.24], [-.11, 5.94, 6.22], [.002, 7.42, 7.34], [.115, 7.76, 7.42], [.223, 7.34, 6.8],
                [.32, 6.36, 5.92], [.42, 6.35, 5.51], [.51, 6.47, 5.45], [.61, 6.19, 5.06], [.72, 5.36, 4.67], [.82, 4.72, 4.37],
                [.89, 4.27, 4.22], [.94, 4.15, 4.31], [1, 4.09, 4.44], [1.07, 4.28, 4.51], [1.14, 4.9, 4.85], [1.23, 5.12, 4.73],
                [1.34, 4.89, 4.6], [1.47, 4.31, 4.17], [1.65, 3.42, 3.64], [1.8, 2.78, 3.1], [1.92, 2.49, 2.94], [2.015, 2.42, 3], [2.072, 1.68, 2.9], [2.09, .2, .3]
            ] : [
                [.05, 6.6, 6.1], [.19, 9.16, 8.32], [.32, 9.59, 8.99], [.43, 9.35, 8.7], [.51, 8.88, 8.11], [.61, 8.23, 7.33],
                [.72, 7.22, 6.48], [.81, 6.07, 5.95], [.88, 5.38, 5.44], [.94, 5.25, 5.28], [1, 5.39, 5.3], [1.067, 5.04, 5.05],
                [1.134, 5.43, 5.2], [1.21, 6.04, 5.55, -.53], [1.29, 6.42, 5.88, -.87], [1.36, 6.38, 5.87, -1],
                [1.45, 5.98, 5.47, -1.04], [1.56, 5.24, 4.72, -.86], [1.69, 4.43, 3.89, -.66], [1.77, 3.91, 3.47, -.59],
                [1.89, 3.49, 2.96, -.46], [1.96, 3.6, 3.18, -.43], [2.05, 3.64, 3.22, -.41], [2.12, .6, .7]
            ];
            const sections = rings.map(([t, depth, width = depth, off = 0]) => {
                const dir = unit(mix(first, second, clamp((t - .84) / .32)));
                const u = unit(cross(v, dir));
                const origin = t < 1 ? mix(a, b, t) : mix(b, c, t - 1);
                return { t, c: add(origin, u, off), depth, width, u, v };
            });
            if (palm) {
                // The radius and palm share the distal rings. Gradually rotate the
                // forearm to the palm normal so the wrist can bear weight in extension.
                const direction = unit(cross(palm[0].v, palm[0].u));
                const handSide = palm[0].v;
                const sign = dot(v, handSide) < 0 ? -1 : 1;
                const lateral = mul(handSide, sign);
                const far = abs(dot(lateral, second)) > .97 ? plane(second, direction) : plane(second, lateral);
                while (sections[sections.length - 1].t > 1.9)
                    sections.pop();
                for (const ring of sections)
                    if (ring.t > 1.37) {
                        ring.v = unit(mix(v, far, clamp((ring.t - 1.37) / .55)));
                        ring.u = unit(cross(ring.v, second));
                    }
                const connection = (t, p, weight, depth, width) => {
                    const f = unit(mix(second, direction, weight));
                    const n = plane(f, unit(mix(far, lateral, weight)));
                    sections.push({ t, c: p, u: unit(cross(n, f)), v: n, depth, width });
                };
                connection(1.894, add(c, second, -2.75), .05, 2.51, 2.98);
                connection(1.963, add(c, second, -1.06), .26, 2.45, 2.96);
                connection(2, mix(c, palm[0].c, .49), .6, 2.51, 3.10);
                connection(2.037, mix(palm[0].c, palm[1].c, .44), .86, 2.55, 3.39);
                for (const ring of palm.slice(1))
                    sections.push({ ...ring, t: 2 + ring.t / 26, u: unit(cross(lateral, direction)), v: lateral });
            }
            const peak = (a) => Math.exp(-a * a);
            sweep(sections, mini ? 14 : 24, silver, (t, x, y) => arm ?
                peak((t - .5) / .193) * (.54 * abs(x) ** 4 - .21 * abs(y) ** 6) + peak((t - .14) / .15) * .27 * abs(y) + peak((t - 1.26) / .24) * .27 * abs(y) ** 3 :
                peak((t - .67) / .24) * (.58 * max(0, x) ** 4 + .35 * abs(y) ** 4) + peak((t - 1) / .07) * max(0, x) ** 5 * .61 + peak((t - 1.29) / .19) * .51 * max(0, -x) ** 2 * abs(y), (t, x, y) => {
                if (arm) {
                    if (tag === 'press')
                        return 1.35 - ((t - .52) / .276) ** 2 - ((x + 1) / .63) ** 2;
                    if (tag === 'delts')
                        return (min(t + .15, .32 - t - .04 * x)) * 8;
                    if (tag === 'curl')
                        return 1.48 - ((t - .533) / .27) ** 2 - ((x - 1) / .56) ** 2;
                }
                else {
                    if (tag === 'quad')
                        return 1.48 - ((t - .485) / .377) ** 2 - ((x - .82) / .89) ** 2;
                    if (tag === 'hinge')
                        return 1.45 - ((t - .507) / .31) ** 2 - ((x + .84) / .706) ** 2;
                    if (tag === 'calf')
                        return 1.48 - ((t - 1.35) / .238) ** 2 - ((x + .81) / .692) ** 2;
                }
                return 0;
            });
        }
        function hand(r, l) {
            const { w, s, e } = l;
            const f = unit(l.finger);
            const onWall = r.wall < 0 && abs(w[0] - r.wall - 4) < .2;
            const floor = (r.bench?.[1] || 0);
            const bearing = onWall || abs(w[1] - floor - 4.35) < .75 && f[1] <= .03 && !l.weight;
            const dorsal = onWall ? X : Y;
            // The thumb is on the medial side of each supporting palm. Both hands
            // use the same contact plane as the wrist constraint, including inclines.
            const z = bearing ? unit(cross(dorsal, f)) : plane(f, abs(dot(f, l.side)) > .98 ? (abs(f[0]) > .96 ? Y : X) : l.side);
            const d = unit(cross(f, z));
            const at = (forward, side = 0, lift = 0) => {
                const v = add(add(add(w, f, forward), z, side * s), d, lift);
                if (bearing) {
                    const pad = 1.02 + 1.82 * clamp((10.56 - forward) / 9) + .84 * clamp((2 - forward) / 3.4);
                    return add(v, dorsal, (onWall ? r.wall : floor) + pad - dot(dorsal, v) + lift);
                }
                return v;
            };
            function digit(points, radii) {
                const rings = [];
                for (let j = 0; j < points.length; j++) {
                    const dir = unit(sub(points[min(j + 1, points.length - 1)], points[max(j - 1, 0)]));
                    const along = plane(dir, abs(dot(dir, d)) > .96 ? z : d);
                    rings.push({ t: j, c: points[j], u: along, v: cross(dir, along), depth: radii[j], width: radii[j] * .97 });
                }
                sweep(rings, mini ? 6 : 10, silver);
            }
            if (l.weight || r.id === 'pull') {
                const g = add(w, f, 5.4);
                const crossbar = r.id === 'goblet' ? Y : ['row', 'rdl', 'splitdb', 'lateral', 'flyback'].includes(r.id) ? X : Z;
                const bar = plane(f, abs(dot(f, crossbar)) > .96 ? (crossbar === X ? Z : X) : crossbar);
                const down = unit(cross(f, bar));
                const grip = (u, v, t) => add(add(add(g, f, u), bar, v * s), down, t * s);
                oval(grip(-.9, 0, 1.6), bar, 4.65, 4.3, 2.22, silver, down);
                if (l.weight && r.id !== 'goblet') {
                    pin(add(g, bar, -10), add(g, bar, 10), 1.5, 0x7d8491);
                    for (const sign of [-1, 1]) {
                        const a = add(g, bar, sign * 6.26), b = add(g, bar, sign * 12.75);
                        body(a, b, f, [[0, .1], [.001, 5.73], [.137, 6.68], [.845, 6.68], [.999, 5.82], [1, .1]], 0x303643, 10);
                        pin(b, add(b, bar, sign * .32), 2.19, 0x8a93a3);
                    }
                }
                for (let j = 0; j < 4; j++) {
                    const x = (j - 1.5) * 2;
                    digit([grip(.85, x, 2.87), grip(3.44, x, 1.9), grip(3.21, x, -1.41), grip(.74, x, -2.36), grip(.13, x, -2.11)], [1.1, 1.12, 1, .86, .11]);
                }
                digit([grip(-2.4, -2.91, 1), grip(-1.68, -4.12, -1.85), grip(.16, -1.46, -3.12), grip(.65, -.84, -3.24)], [1.64, 1.41, 1.13, .37]);
                return;
            }
            // Palm heel, metacarpal arch, thenar pad, thumb and four tapered fingers.
            const palm = [[.44, 2.44, 3.22], [2.23, 2.57, 3.69], [4.57, 2.13, 4.27], [6.93, 1.73, 4.54], [8.26, 1.52, 4.32], [9.18, 1.18, 4.05], [9.62, .19, 3.66]].map(([t, depth, width]) => ({ t, c: at(t), u: d, v: z, depth, width }));
            const curl = bearing ? 0 : 1.95;
            const fan = bearing ? 1.22 : .45;
            for (let j = 0; j < 4; j++) {
                const side = (j - 1.5) * 2.07, spread = [-1.43, -.39, .79, 2.2][j] * fan;
                const tip = [16.96, 18.3, 17.43, 15.41][j];
                const radius = j === 3 ? .85 : 1;
                const finger = (u, h) => at(8.23 + (tip - 8.23) * u, side + spread * u, h - curl * u * u);
                digit([finger(-.04, 0), finger(.125, .13), finger(.34, .04), finger(.49, .085), finger(.574, .045), finger(.758, -.006), finger(.89, -.062), finger(.968, -.11), finger(1, -.145)], [1.21, 1.13, .97, 1.016, .93, .87, .799, .612, .12].map(a => a * radius));
            }
            digit([at(1.93, -1.7), at(4.54, -3.43), at(6.12, -4.6, -.09), at(7.36, -5.81, 0), at(9.12, -7.69, .062), at(10.72, -8.71, .09), at(11.24, -9.11, .07), at(11.51, -9.27, .04)], [1.73, 2.02, 1.72, 1.36, 1.23, 1.11, .77, .16]);
            return palm;
        }
        function athlete(r, q) {
            const { hip, up, front, across, look, head } = r;
            const tag = muscleZone(r.id);
            const p = (h, x = 0, w = 0) => add(add(add(hip, up, h), front, x), across, w);
            const peak = (a) => Math.exp(-a * a);
            const inhale = .28 * sin(q * TAU);
            // Torso loft. Local relief keeps the chest, abdomen, latissimus
            // and spinal groove on the same surface while the body tilts.
            stack(hip, up, front, [
                [-7, 7.8, 12.8], [-1, 10.54, 15.18], [6, 10.17, 14.54, -.43], [11, 10.13, 13.65, -.33],
                [17, 10.11, 13.26, -.27], [23, 10.98, 14.43, -.34], [28, 11.24, 15.5, -.41], [32, 11.67, 16.83, -.45],
                [35, 11.76, 17.87, -.49], [38, 12.16, 18.7, -.51], [42, 12.39, 19.48, -.56], [46, 11.84, 20.18, -.52],
                [49, 10.62, 20.89, -.6], [52, 9.64, 20.6, -.92], [54.3, 8.82, 19.4, -1.2], [56, 7.39, 16.71, -1.22],
                [57.72, 6.52, 11.83, -.95], [59.52, 5.46, 7.54, -.32], [61, 4.49, 5.4, .3], [62.3, 1.37, 2.09, .41]
            ], silver, (t, x, y) => {
                const z = abs(y);
                if (x > 0) {
                    const pec = 2.17 * peak((t - 42 - z * 2.58) / 6.8) * peak((z - .46) / .44);
                    const rectus = peak((z - .213) / .22) * peak((t - 24) / 14) * (.82 + .24 * cos((t - 22) * .98));
                    return x * (pec + rectus - .47 * peak((t - 36.18 - z * 1.9) / 1.1) * peak((z - .37) / .38) + inhale * peak((t - 35) / 14));
                }
                return -x * ((.9 * peak((z - .27) / .22) - .82 * peak(y / .112)) * (.46 + peak((t - 44) / 13)) + .68 * peak((t - 44) / 9) * peak((z - .58) / .25));
            }, (t, x, y) => {
                const z = abs(y);
                if (tag === 'press' && x > 0)
                    return min(1.73 - ((t - 43.55 - 2 * z) / 6.38) ** 2 - ((z - .439) / .44) ** 2, z * 11.5 - .24, (x - .24) * 3);
                if (tag === 'core')
                    return min(1.39 - ((t - 23.59) / 12.9) ** 2 - ((z - .19) / .792) ** 2, (x - .05) * 2);
                if (tag === 'back')
                    return min(1.57 - ((t - 40 - 6 * z) / 15.67) ** 2 - ((z - .42) / .59) ** 2, (z - .085) * 6, (-x - .1) * 4);
                return 0;
            });
            const collar = unit(add(up, front, .114));
            stack(p(54, -.9), collar, front, [[0, 5.7, 9.71], [3.72, 5.64, 8.22], [6.3, 5.31, 6.46], [8.6, 5.18, 5.36], [12, 5.31, 5.27], [15, 5.95, 5.75], [18, 4.9, 5.03]], silver, (t, x, y) => .47 * peak((abs(y) - .27 - .047 * t) / .133) * max(0, x));
            // Neutral adult profile with a jaw, brow, nose bridge, ears and occiput.
            const base = p(60.1, 2.04);
            const face = (h, x, z = 0) => add(add(add(base, head, h), look, x), across, z);
            stack(base, head, look, [
                [3.41, .87, 1.93, 6.23], [4.26, 2.99, 3.97, 5.04], [5.34, 5.73, 5.38, 2.4], [7.12, 7.1, 6.1, .86],
                [8.16, 7.54, 6.45, .43], [9.8, 8.18, 6.92, .09], [11.76, 8.46, 7.24, -.42],
                [13.54, 8.7, 7.49, -.88], [15.21, 9.61, 7.72, -.92], [17.38, 9.63, 7.7, -1.13],
                [19.33, 9.03, 7.43, -1.16], [21.4, 8.43, 6.93, -1.31], [23.19, 7.15, 5.95, -1.56],
                [24.47, 5.37, 4.33, -1.59], [25.32, 3.51, 2.79, -1.62], [25.81, .16, .17, -1.53]
            ], silver, (t, x, y) => x > 0 ? x * (2.65 * peak((t - 10.81) / 2.78) * peak(y / .146) - .52 * peak((t - 13) / 1.73) * peak((abs(y) - .38) / .26) + .56 * peak((t - 11) / 2.1) * peak((abs(y) - .59) / .29) + .27 * peak((t - 7.7) / .66)) : 0);
            for (const s of [-1, 1]) {
                oval(face(11.87, -.86, s * 7.19), unit(add(head, look, -.17)), 2.51, 1.45, 1.03, silver, across);
                oval(face(12, -.74, s * 7.89), head, 1.58, .91, .48, 0xb4aba5, across, .92);
            }
            stack(hip, up, front, [[-13, 1.7, 6.62, -.82], [-11.65, 7.1, 12.03, -1], [-8.04, 11.44, 15.4, -1.11], [-4, 12.25, 16.48, -1.28], [.05, 12.33, 16.71, -1.07], [5, 11.9, 16.15, -.85], [9, 11.18, 15.32, -.49], [10.69, 10.88, 14.98, -.46], [10.93, 9.77, 13.5, -.38]], ash, (t, x, y) => x < 0 ? max(0, -x) * peak((t + 3) / 8) * (1.18 * peak((abs(y) - .52) / .32) - .54 * peak(y / .15)) : 0, (t, x, y) => tag === 'hip' ? min(1.45 - ((t + 3.8) / 7.4) ** 2 - ((abs(y) - .52) / .53) ** 2, (-x - .06) * 3, abs(y) * 7) : 0);
            body(p(8, -.34), p(10.31, -.48), front, [[0, 11.64, 15.83], [.95, 11.25, 15.28], [1, 10.53, 14.51]], 0x342f34);
            for (const l of r.limbs) {
                const { sh, e, w, h, k, a, s } = l;
                limb(sh, e, w, front, true, tag, hand(r, l));
                const arm = unit(sub(e, sh));
                const delta = add(mix(sh, e, .076), across, -s * 1.09);
                oval(delta, arm, 8.32, 7.32, 7.25, highlightOn && tag === 'delts' ? highlight : silver, across);
                limb(h, k, a, front, false, tag);
                stack(h, unit(sub(k, h)), abs(dot(unit(sub(k, h)), across)) > .98 ? front : across, [
                    [-6.91, 2.1, 5.56], [-4.18, 6.62, 9.17], [.08, 8.74, 10.69], [5.3, 9.83, 11.22], [11.87, 10.18, 11.09], [17.18, 9.89, 10.6], [17.65, 8.29, 9.45]
                ], ash);
                body(h, k, across, [[.37, 10.07, 10.86], [.386, 10.04, 10.74]], 0x665f62);
                const sole = soles;
                // Shoes are anchored to the ankle, including heel, toe and tread.
                const side = r.id === 'side' || r.id === 'sideleg';
                const foot = side ? front : [-cos(l.foot), -sin(l.foot), 0], lift = side ? up : [-sin(l.foot), cos(l.foot), 0];
                const shoe = (x, y, z = 0) => add(add(add(a, foot, x), lift, y), side ? across : Z, z);
                // Collar, toe box, heel counter, laces, contrast outsole.
                body(shoe(-7.05, -2), shoe(19, -2), lift, [
                    [0, 2.12, 3.05, -.16], [.052, 5.20, 4.21, -.1], [.13, 6.67, 4.93, -.12], [.25, 6.42, 5.23, 0], [.34, 6.38, 5.25, -.12], [.48, 5.16, 5.33, -.72],
                    [.61, 3.94, 5.61, -1.55], [.73, 3.57, 5.93, -1.62], [.86, 3.07, 5.6, -1.93], [.941, 2.65, 4.46, -1.94], [.992, 1.48, 2.26, -2.1], [1, .27, .5, -2.06]
                ], 0xf7f4ef);
                body(shoe(-7.21, -6.64), shoe(19.7, -6.64), lift, [[0, .63, 3.84], [.047, 2.27, 4.92], [.11, 2.47, 5.24], [.32, 2.27, 5.41], [.54, 1.89, 5.47], [.78, 1.83, 6.11, .16], [.92, 1.82, 5.34, .83], [.985, 1, 2.77, 1.52], [1, .31, .91, 1.65]], 0xcfcac6);
                body(shoe(-6.96, -8.48), shoe(19.46, -8.48), lift, [[0, .08, 3.41, .41], [.08, .61, 4.53], [.34, .54, 4.93], [.57, .46, 5.21, .28], [.79, .55, 5.74, .38], [.92, .59, 4.51, 1.11], [1, .24, 1.9, 2.21]], sole);
                body(shoe(-.25, 1), shoe(-.25, 5.26), foot, [[0, 5.83, 4.95], [.61, 5.43, 4.81], [.79, 5.51, 4.83], [.99, 5.11, 4.47], [1, 3.91, 3.51]], 0xe7e2dd);
                if (!mini) {
                    body(shoe(-.25, 4.46), shoe(-.25, 5.24), foot, [[0, 5.45, 4.72], [.76, 5.37, 4.69], [1, 4.59, 4.06]], 0x69616a);
                    pin(shoe(-6.54, -2.77), shoe(-5.64, 5.98), .97, 0x47414a);
                    pin(shoe(-5.76, 5), shoe(-5.6, 6.32), 1.01, 0xff8053);
                    for (const sign of [-1, 1]) {
                        pin(shoe(-5.45, -3.38, sign * 4.31), shoe(.5, -3.55, sign * 5.08), 1.05, 0x595260);
                        pin(shoe(-.05, -3.45, sign * 5.02), shoe(6.99, .075, sign * 5.02), .97, 0x595260);
                        pin(shoe(-2.55, -5.03, sign * 4.85), shoe(1.55, -5.04, sign * 5.13), .36, 0xd9845b);
                    }
                    for (let i = 0; i < 5; i++) {
                        const u = 3.99 + i * 1.46, b = 2.48 - i * .588;
                        pin(shoe(u, b, -2.67), shoe(u + .54, b + .29, 0), .46, 0xbfbcb9);
                        pin(shoe(u + .54, b + .29, 0), shoe(u, b, 2.67), .46, 0xbfbcb9);
                    }
                }
            }
            if (r.id === 'goblet') {
                const c = add(mix(r.limbs[0].w, r.limbs[1].w, .5), Y, 1);
                pin(add(c, Y, -10), add(c, Y, 10), 1.42, 0x9c9891);
                for (const t of [-1, 1])
                    pin(add(c, Y, 6 * t), add(c, Y, 12 * t), 6.3, 0x36343b);
            }
            if (r.id === 'pull')
                pin(...r.limbs.map(l => add(l.w, l.finger, 5.4)), .9, 0xb57054);
            if (r.id === 'bike') {
                for (const x of [-51, 50]) {
                    let last = [x, 53, 0];
                    for (let i = 1; i <= 26; i++) {
                        const v = [x + 26 * sin(TAU * i / 26), 27 + 26 * cos(TAU * i / 26), 0];
                        pin(last, v, 1.28, 0x383c43);
                        last = v;
                    }
                    pin([x, 27, 0], [13, 70, 0], 2.1, 0x717683);
                    pin([x, 27, 0], [0, 27, 0], 2, 0x717683);
                }
                pin([-51, 27, 0], [-58, 102, 0], 2.3, 0x767788);
                pin([-58, 102, -23], [-58, 102, 23], 2.2, 0x353845);
            }
        }
        // Place the profile guide at the actual rig joints. It follows the motion
        // and is hidden as soon as the user turns the camera away from the side.
        function alignment(r, l) {
            const kneel = r.id === 'kneepush' || r.id === 'kneeling';
            const sitting = r.id === 'wallsit' || r.id === 'wallslide';
            const push = ['push', 'widepush', 'narrowpush', 'wallpush', 'benchpush', 'counter', 'plank', 'high', 'inclinehold', 'shouldertap'].includes(r.id);
            if (!kneel && !push && !sitting)
                return;
            const points = (sitting ? [l.sh, l.h, l.k, l.a] : [l.sh, l.h, kneel ? l.k : l.a]).map(project);
            const u = min(width / 390, height / 260);
            ctx.save();
            ctx.beginPath();
            points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.strokeStyle = 'rgba(57,34,22,.43)';
            ctx.lineWidth = 2.8 * u;
            ctx.stroke();
            ctx.strokeStyle = '#fffdf9';
            ctx.setLineDash([3.2 * u, 3.5 * u]);
            ctx.lineWidth = 1.36 * u;
            ctx.stroke();
            ctx.setLineDash([]);
            for (const [x, y] of points) {
                ctx.beginPath();
                ctx.arc(x, y, u * 4.24, 0, TAU);
                ctx.fillStyle = '#f67643';
                ctx.strokeStyle = '#fff';
                ctx.lineWidth = 1.85 * u;
                ctx.fill();
                ctx.stroke();
            }
            ctx.restore();
        }
        return function render(id, q, view) {
            const rig = poseAt(id, q), { yaw, elevation, zoom } = view;
            const [center, ...bounds] = framing(id);
            origin = center;
            sx = [cos(yaw), 0, sin(yaw)];
            sz = [-sin(yaw) * cos(elevation), sin(elevation), cos(yaw) * cos(elevation)];
            sy = cross(sz, sx);
            let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
            for (const b of bounds) {
                const a = sub(b, center), x = dot(a, sx), y = dot(a, sy);
                x0 = min(x0, x);
                x1 = max(x1, x);
                y0 = min(y0, y);
                y1 = max(y1, y);
            }
            origin = add(add(center, sx, (x0 + x1) / 2), sy, (y0 + y1) / 2);
            scale = min(width / (x1 - x0 + 23), height / (y1 - y0 + 26)) * zoom;
            highlightOn = view.heat !== false;
            const near = rig.limbs[id === 'side' || id === 'sideleg' && view.focus === 'hands' ? 0 : sz[2] >= 0 ? 1 : 0];
            if (view.focus === 'hands') {
                origin = add(near.w, near.finger, 6.8);
                scale = min(width / 52, height / 36);
            }
            else if (view.focus === 'feet') {
                origin = add(add(near.a, id === 'side' || id === 'sideleg' ? rig.front : [-cos(near.foot), -sin(near.foot), 0], 6), Y, 3);
                scale = min(width / 58, height / 43);
            }
            ctx.clearRect(0, 0, width, height);
            zbuf.fill(-10000);
            rgba.fill(0);
            surface(rig, view.focus === 'hands');
            athlete(rig, q);
            paint.putImageData(pixels, 0, 0);
            ctx.drawImage(layer, 0, 0);
            if (view.alignment && view.focus === 'full')
                alignment(rig, near);
        };
    }
    function startStudio(canvas, { id, yaw, phase }, live, progress) {
        const render = createRenderer(canvas);
        const home = { yaw: yaw, elevation: id === 'shouldertap' ? .016 : .18, zoom: 1, heat: true, focus: 'full' };
        let view = { ...home }, speed = 1, q = phase, playing = live, hidden = false;
        let req = 0, last = 0, dirty = true;
        const tick = (now) => {
            req = 0;
            if (hidden)
                return;
            if (dirty || playing && now - last > 31) {
                if (playing && last)
                    q = (q + Math.min(64, now - last) * speed / (id === 'wallsit' ? 6900 : 4650)) % 1;
                render(id, q, view);
                progress?.(q);
                last = now;
                dirty = false;
            }
            if (playing)
                req = requestAnimationFrame(tick);
        };
        const redraw = () => { dirty = true; if (!req)
            req = requestAnimationFrame(tick); };
        const watch = new IntersectionObserver(entries => { hidden = !entries[0].isIntersecting; if (!hidden) {
            last = 0;
            redraw();
        } });
        watch.observe(canvas);
        redraw();
        return {
            play: (v) => { playing = v; last = 0; redraw(); },
            speed: (rate) => { speed = rate; },
            seek: (p) => { q = Math.min(1, Math.max(0, p)); playing = false; redraw(); },
            angle: (yaw, elevation) => { view = { ...view, yaw, elevation, alignment: yaw === 0 && elevation < .1 }; redraw(); },
            turn: (dx, dy) => { view.alignment = false; view.yaw += dx; view.elevation = Math.min(1.42, Math.max(-.15, view.elevation + dy)); redraw(); },
            highlight: (active) => { view.heat = active; redraw(); },
            focus: (focus) => {
                const wall = id === 'calfwall' || id === 'wallpush';
                const floor = ['counter', 'push', 'kneepush', 'benchpush', 'widepush', 'narrowpush', 'high', 'plank', 'kneeling', 'inclinehold', 'shouldertap', 'climb', 'bird', 'armreach', 'legreach', 'cat', 'stretch'].includes(id);
                const near = focus === 'hands' ? (wall ? [-1.16, .16] : id === 'side' || id === 'sideleg' ? [.48, .62] : floor ? [.96, .74] : [.49, .22]) : [.52, .17];
                view = { ...view, focus, alignment: false, yaw: focus === 'full' ? home.yaw : near[0], elevation: focus === 'full' ? home.elevation : near[1] };
                redraw();
            },
            reset: () => { view = { ...home, heat: view.heat }; redraw(); },
            dispose: () => { watch.disconnect(); cancelAnimationFrame(req); }
        };
    }
    root.ShenkRenderer = { createRenderer, startStudio, poseAt };
})(globalThis);
